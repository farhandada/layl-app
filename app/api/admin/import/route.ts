import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { cutRanges } from "@/lib/audio-edit";
import type { EditMap } from "@/lib/edit-map";
import { runDetectionChain } from "@/lib/detect-chain";
import { verifyRecitation, withAudioFile } from "@/lib/detect-audio";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { measureAndLogLoudness } from "@/lib/audio-loudness";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { rejectionMessage } from "@/lib/recitation-check";
import { putObject, StorageQuotaExceededError } from "@/lib/storage";
import { splitRecording, type SplitAttempt, type SplitPiece } from "@/lib/split-recording";
import { formatTime } from "@/lib/types";
import {
  ExtractError,
  extractAudio,
  fetchThumbnail,
  validateSourceUrl,
} from "@/lib/extract";

/** What a split piece becomes on the Track row. */
function pieceData(piece: SplitPiece) {
  if (piece.group) {
    return {
      title: piece.group.surahName,
      surahName: piece.group.surahName,
      surahNumber: piece.group.surahNumber,
      ayahStart: piece.group.ayahStart,
      ayahEnd: piece.group.ayahEnd,
      needsReview: false,
    };
  }

  // Cut out and kept rather than dropped, but not confident enough to name —
  // the same "blank beats a guess" rule as everywhere else in the app, and it
  // lands in the same Needs tagging queue as any other unconfirmed detection.
  const range = `${formatTime(piece.startSeconds)}–${
    piece.endSeconds === null ? "end" : formatTime(piece.endSeconds)
  }`;
  return {
    title: `Unidentified piece (${range})`,
    surahName: null,
    surahNumber: null,
    ayahStart: null,
    ayahEnd: null,
    needsReview: true,
  };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Downloading + transcoding a long recitation takes a while.
export const maxDuration = 600;

const Body = z.object({
  url: z.string().trim().min(1),
  title: z.string().trim().min(1).max(300),
  reciterId: z.string().trim().min(1).optional(),
  reciterName: z.string().trim().min(1).max(120).optional(),
  surahName: z.string().trim().max(120).nullish(),
  surahNumber: z.coerce.number().int().min(1).max(114).nullish(),
  ayahStart: z.coerce.number().int().min(1).max(286).nullish(),
  ayahEnd: z.coerce.number().int().min(1).max(286).nullish(),
  thumbnailUrl: z.string().trim().url().nullish(),
  /** Trim leading silence so playback starts at the recitation. */
  trimSilence: z.boolean().default(true),
  /**
   * Where a supplied surah came from. The client knows whether the value was
   * left as parsed or changed by hand; the server can't tell them apart.
   */
  surahSource: z.enum(["title", "manual"]).default("title"),
  /** Set false to skip the OCR fallback's extra video download. */
  allowOcr: z.boolean().default(true),
  /**
   * Cut a recording that covers several surahs into a track each.
   *
   * Opt-in because it transcribes the whole recording rather than the first
   * five minutes, which is the difference between an import that takes seconds
   * and one that takes a minute or two.
   */
  splitOnImport: z.boolean().default(false),
  /**
   * Whether a surah picked back up in a later rakah becomes one track or stays
   * as one track per rakah. Only meaningful alongside `splitOnImport`.
   */
  combineContinuations: z.boolean().default(true),
  /**
   * Every Al-Fatihah opening to cut out, as offsets in the untouched download.
   *
   * A Taraweeh recording says it once per rakah, not once, so this is a list
   * rather than the single range it used to be. Sent as ranges rather than a
   * flag because the server would otherwise have to transcribe the recording a
   * second time to rediscover something the Add form already knows —
   * detection ran there before this request was made.
   */
  excludeRanges: z
    .array(
      z.object({
        startSeconds: z.number().min(0),
        endSeconds: z.number().min(0),
      }),
    )
    .nullish(),
});

/**
 * Tighter than uploads: an import spends a yt-dlp download and a transcode
 * per request, so this is the more expensive endpoint to have hammered.
 */
const IMPORT_LIMIT = 10;
const IMPORT_WINDOW_SECONDS = 60 * 10;

export async function POST(req: Request) {
  const limit = rateLimit(clientKey(req), IMPORT_LIMIT, IMPORT_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many imports. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const body = parsed.data;

  let sourceUrl: string;
  try {
    sourceUrl = validateSourceUrl(body.url);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof ExtractError ? err.message : "Invalid link" },
      { status: 400 },
    );
  }

  // findFirst, not findUnique: a source that was split has one row per surah,
  // all sharing this URL. Any of them means the link is already imported.
  const existing = await prisma.track.findFirst({
    where: { sourceUrl },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json(
      { error: "That link is already in your library." },
      { status: 409 },
    );
  }

  // Checked before spending minutes on a download, but deliberately not
  // *created* until the download has been checked — see reciterIsResolvable.
  if (!(await reciterIsResolvable(body.reciterId, body.reciterName))) {
    return NextResponse.json(
      { error: "Pick an existing reciter or enter a new name." },
      { status: 400 },
    );
  }

  try {
    // Cutting the Fatihah out takes the place of the silence trim rather than
    // stacking on it. The opening starts at zero, so removing it removes any
    // dead air in front of it anyway, and running both would leave detection's
    // offsets — which describe the untouched download — pointing at audio that
    // had already been shifted underneath them.
    //
    // Splitting turns both off outright, not just the exclude/trim tradeoff
    // between each other: splitRecording drops every Fatihah occurrence and
    // any silence itself, per piece, and it needs `raw` and `mp3` on the
    // identical, unshifted timeline to line cuts up correctly — which a trim
    // or an exclude applied to `mp3` alone would break.
    const excluding =
      !body.splitOnImport && body.excludeRanges && body.excludeRanges.length > 0
        ? body.excludeRanges
        : null;
    const extracted = await extractAudio(sourceUrl, {
      trimSilence: body.splitOnImport ? false : excluding ? false : body.trimSilence,
    });
    let { mp3, durationSeconds } = extracted;
    const { raw, original, trim } = extracted;

    // Checked on the untouched download, before a cover is fetched or a byte is
    // stored. Same gate as the upload route and for the same reason: a link is
    // just as capable of pointing at a MrBeast video as a file picker is, and
    // the passage matchers downstream will happily name a surah for one.
    const recitation = await withAudioFile(mp3, (audioPath) =>
      verifyRecitation(audioPath, durationSeconds),
    );
    if (recitation === null) {
      return NextResponse.json(
        {
          error:
            "Imports can't be checked right now, so nothing was added. " +
            "Whisper isn't available on the server.",
        },
        { status: 503 },
      );
    }
    if (!recitation.ok) {
      return NextResponse.json(
        { error: rejectionMessage(recitation) },
        { status: 422 },
      );
    }

    // Safe to create now: everything that could still turn this import away has
    // had its say. Validated far above, so a missing one here is impossible
    // rather than something the user can act on.
    const reciter = await resolveReciter(body.reciterId, body.reciterName);
    if (!reciter) {
      return NextResponse.json(
        { error: "Pick an existing reciter or enter a new name." },
        { status: 400 },
      );
    }

    // Recorded as an ordinary edit, so the editor opens showing the cuts and
    // can undo them — the same contract the silence trim already honours.
    let excludeMap: EditMap | null = null;
    let excludedOriginal: Buffer | null = null;
    if (excluding) {
      const cut = await cutRanges(mp3, excluding);
      if (cut) {
        excludedOriginal = mp3;
        mp3 = cut.mp3;
        durationSeconds = cut.durationSeconds;
        excludeMap = cut.editMap;
      }
    }

    let coverUrl: string | null = null;
    if (body.thumbnailUrl) {
      const thumb = await fetchThumbnail(body.thumbnailUrl);
      if (thumb) {
        const ext = thumb.contentType.includes("png") ? "png" : "jpg";
        coverUrl = await putObject(
          `covers/${randomUUID()}.${ext}`,
          thumb.buffer,
          thumb.contentType,
        );
      }
    }

    const { ayahStart, ayahEnd } = normalizeAyahRange(body.ayahStart, body.ayahEnd);

    // A recording spanning several surahs becomes a track each, when asked for
    // and when the seams are clear enough to trust.
    //
    // Decided before the whole-file audio is uploaded, not after: when it splits,
    // the pieces are the only audio anyone needs, and storing the full recording
    // alongside them would leave a dead copy of every split import — around
    // 200 MB for a four-hour one.
    const split = body.splitOnImport
      ? await splitRecording(raw, mp3, durationSeconds, {
          combine: body.combineContinuations,
        })
      : null;

    if (split?.pieces) {
      const tracks = await prisma.$transaction((tx) =>
        Promise.all(
          split.pieces!.map((piece) =>
            tx.track.create({
              data: {
                reciterId: reciter.id,
                ...pieceData(piece),
                detectionMethod: "audio",
                detectionConfidence: piece.confidence,
                audioUrl: piece.audioUrl,
                coverUrl,
                durationSeconds: piece.durationSeconds,
                loudnessLufs: piece.loudnessLufs,
                truePeakDb: piece.truePeakDb,
                sourceUrl,
                sourceStartSeconds: piece.startSeconds,
                sourceEndSeconds: piece.endSeconds,
              },
            }),
          ),
        ),
      );

      logSplit(sourceUrl, split);

      return NextResponse.json({
        ok: true,
        track: tracks[0],
        tracks,
        trim,
        split: {
          applied: true,
          sections: split.pieces.map((p) => ({
            surahName: p.group?.surahName ?? "Unidentified piece",
            rakahs: p.group?.sections.length ?? 1,
          })),
        },
      });
    }

    // Measured against what will actually be played: after any trim, so
    // leading silence can't drag the average down and over-boost the track.
    const loudness = await measureAndLogLoudness(mp3, body.title);

    // One track, so the whole recording is what gets stored.
    const audioUrl = await putObject(
      `audio/${randomUUID()}.mp3`,
      mp3,
      "audio/mpeg",
    );

    // The untouched download is kept only when we actually cut something, so
    // the trim can be undone later without re-downloading. A Fatihah cut counts
    // as cutting something, and its source is the download before the cut.
    const keepAsOriginal = excludedOriginal ?? original;
    const originalAudioUrl = keepAsOriginal
      ? await putObject(
          `audio/${randomUUID()}-original.mp3`,
          keepAsOriginal,
          "audio/mpeg",
        )
      : null;

    // Detection only has to work when the form didn't already answer it. The
    // audio is written to a temp file because transcription needs a path, and
    // by this point the mp3 only exists in memory and in storage. Transcribed
    // from `raw` rather than `mp3` for the same reason splitRecording is: one
    // lossy generation from the source instead of two. Passage identity
    // doesn't need to line up with any offset into the stored `mp3`, so using
    // the untouched download here is safe even when `mp3` was trimmed or cut.
    const detection = await withTempAudio(raw, (audioPath) =>
      runDetectionChain({
        providedSurahNumber: body.surahNumber ?? null,
        providedAyahStart: ayahStart,
        providedAyahEnd: ayahEnd,
        providedMethod: body.surahSource,
        audioPath,
        sourceUrl,
        durationSeconds,
        allowOcr: body.allowOcr,
      }),
    );

    const track = await prisma.track.create({
      data: {
        reciterId: reciter.id,
        title: body.title,
        // Prefer what the form supplied; fall back to whatever detection found.
        surahName: body.surahName ?? detection.surahName,
        surahNumber: body.surahNumber ?? detection.surahNumber,
        ayahStart: ayahStart ?? detection.ayahStart,
        ayahEnd: ayahEnd ?? detection.ayahEnd,
        detectionMethod: detection.method,
        detectionConfidence: detection.confidence,
        needsReview: detection.needsReview,
        audioUrl,
        originalAudioUrl,
        trimOffsetSeconds: trim?.applied ? trim.offsetSeconds : null,
        // The automatic trim is recorded as an edit like any other, so the
        // audio editor opens showing it and can widen or undo it. Without this
        // the import would be a second, invisible kind of edit. The Fatihah cut
        // is the same idea and is mutually exclusive with the trim above, since
        // excluding it turns the silence trim off.
        editMap:
          excludeMap ??
          (trim?.applied
            ? {
                version: 1,
                trimStart: trim.offsetSeconds,
                trimEnd: null,
                cuts: [],
                sourceDurationSeconds:
                  durationSeconds + Math.round(trim.offsetSeconds),
              }
            : undefined),
        coverUrl,
        durationSeconds,
        loudnessLufs: loudness?.lufs ?? null,
        truePeakDb: loudness?.truePeakDb ?? null,
        sourceUrl,
      },
    });

    if (split) logSplit(sourceUrl, split);

    return NextResponse.json({
      ok: true,
      track,
      tracks: [track],
      trim,
      detection,
      // Present but not applied when a split was asked for and declined, so the
      // form can say why rather than silently importing one track.
      split: split ? { applied: false, reason: split.reason } : null,
    });
  } catch (err) {
    if (err instanceof ExtractError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof StorageQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 507 });
    }
    console.error("import failed", err);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}

/**
 * Dev-facing account of what the splitter decided, matching the [probe] log.
 *
 * A declined split looks identical to an ordinary import from the outside, so
 * without this the only way to find out why is to add logging and try again.
 */
function logSplit(url: string, attempt: SplitAttempt): void {
  if (process.env.NODE_ENV === "production") return;

  const lines = attempt.pieces
    ? attempt.pieces.map((p, i) => {
        const g = p.group;
        const name = g ? g.surahName : "unidentified";
        const range = g?.ayahStart ? `${g.ayahStart}-${g.ayahEnd}` : g ? "whole surah" : "—";
        const rakahs =
          g && g.sections.length > 1 ? ` — ${g.sections.length} rakahs stitched together` : "";
        return `    ${String(i + 1).padStart(2)}. ${name.padEnd(14)} ${range.padEnd(12)} conf ${p.confidence.toFixed(2)}${rakahs}`;
      })
    : [`    declined — ${attempt.reason}`];

  console.log(`\n[split] ${url}\n${lines.join("\n")}\n`);
}

/**
 * Runs `fn` with the audio available as a file on disk, cleaning up after.
 * Detection tools take paths, not buffers.
 */
async function withTempAudio<T>(
  audio: Buffer,
  fn: (audioPath: string) => Promise<T>,
): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-detect-"));
  // No extension: `audio` may be the raw, pre-transcode download in whatever
  // container the source used, and ffmpeg probes content rather than the name.
  const audioPath = path.join(dir, "audio");

  try {
    await fs.writeFile(audioPath, audio);
    return await fn(audioPath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Whether these fields name a reciter, without creating one.
 *
 * Split from the creation below so a request that is going to be refused —
 * a dead link, or a recording that turns out not to be recitation — doesn't
 * leave a reciter profile behind it. Creating on the way past is how the
 * database filled up with junk profiles in the first place, and one attached to
 * no tracks is invisible to the pruning in lib/reciter-cleanup.ts, which only
 * runs when a track is deleted.
 */
async function reciterIsResolvable(id?: string, name?: string): Promise<boolean> {
  if (id) {
    const existing = await prisma.reciter.findUnique({
      where: { id },
      select: { id: true },
    });
    return existing !== null;
  }
  return Boolean(name);
}

/** Creates the reciter if needed. Only called once the import will go through. */
async function resolveReciter(id?: string, name?: string) {
  if (id) {
    return prisma.reciter.findUnique({ where: { id }, select: { id: true } });
  }
  if (name) {
    return prisma.reciter.upsert({
      where: { name },
      create: { name },
      update: {},
      select: { id: true },
    });
  }
  return null;
}
