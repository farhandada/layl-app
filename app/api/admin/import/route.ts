import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  planSegments,
  sliceSegments,
  snapCuts,
  type Snapped,
} from "@/lib/audio-split";
import { transcribeWithTimestamps } from "@/lib/detect-audio";
import {
  MIN_SECTION_CONFIDENCE,
  findSections,
  type SurahSection,
} from "@/lib/detect-boundaries";
import { runDetectionChain } from "@/lib/detect-chain";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { putObject } from "@/lib/storage";
import {
  ExtractError,
  extractAudio,
  fetchThumbnail,
  validateSourceUrl,
} from "@/lib/extract";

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
});

export async function POST(req: Request) {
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

  // Resolve the reciter before spending minutes on a download.
  const reciter = await resolveReciter(body.reciterId, body.reciterName);
  if (!reciter) {
    return NextResponse.json(
      { error: "Pick an existing reciter or enter a new name." },
      { status: 400 },
    );
  }

  try {
    const extracted = await extractAudio(sourceUrl, {
      trimSilence: body.trimSilence,
    });
    const { mp3, durationSeconds, original, trim } = extracted;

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
      ? await attemptSplit(mp3, durationSeconds)
      : null;

    if (split?.pieces) {
      const tracks = await prisma.$transaction((tx) =>
        Promise.all(
          split.pieces!.map((piece) =>
            tx.track.create({
              data: {
                reciterId: reciter.id,
                title: piece.section.surahName,
                surahName: piece.section.surahName,
                surahNumber: piece.section.surahNumber,
                ayahStart: piece.section.ayahStart,
                ayahEnd: piece.section.ayahEnd,
                detectionMethod: "audio",
                detectionConfidence: piece.section.confidence,
                // Every piece cleared MIN_SECTION_CONFIDENCE to get here.
                needsReview: false,
                audioUrl: piece.audioUrl,
                coverUrl,
                durationSeconds: piece.durationSeconds,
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
          cuts: split.cuts,
          sections: split.pieces.map((p) => p.section),
        },
      });
    }

    // One track, so the whole recording is what gets stored.
    const audioUrl = await putObject(
      `audio/${randomUUID()}.mp3`,
      mp3,
      "audio/mpeg",
    );

    // The untouched download is kept only when we actually cut something, so
    // the trim can be undone later without re-downloading.
    const originalAudioUrl = original
      ? await putObject(`audio/${randomUUID()}-original.mp3`, original, "audio/mpeg")
      : null;

    // Detection only has to work when the form didn't already answer it. The
    // audio is written to a temp file because transcription needs a path, and
    // by this point the mp3 only exists in memory and in storage.
    const detection = await withTempAudio(mp3, (audioPath) =>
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
        // the import would be a second, invisible kind of edit.
        editMap: trim?.applied
          ? {
              version: 1,
              trimStart: trim.offsetSeconds,
              trimEnd: null,
              cuts: [],
              sourceDurationSeconds:
                durationSeconds + Math.round(trim.offsetSeconds),
            }
          : undefined,
        coverUrl,
        durationSeconds,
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
    console.error("import failed", err);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}

type SplitPiece = {
  section: SurahSection;
  audioUrl: string;
  durationSeconds: number;
  startSeconds: number;
  endSeconds: number | null;
};

type SplitAttempt = {
  pieces: SplitPiece[] | null;
  cuts: Snapped[];
  /** Why no split happened, for the response and the log. */
  reason: string | null;
};

const NO_SPLIT = (reason: string): SplitAttempt => ({
  pieces: null,
  cuts: [],
  reason,
});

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
        const s = p.section;
        const range = s.ayahStart ? `${s.ayahStart}-${s.ayahEnd}` : "whole surah";
        const snap = attempt.cuts[i - 1];
        const cut = snap
          ? `cut ${snap.atSeconds}s${snap.snapped ? " (snapped to a pause)" : " (no pause nearby)"}`
          : "from the start";
        return `    ${String(i + 1).padStart(2)}. ${s.surahName.padEnd(14)} ${range.padEnd(12)} conf ${s.confidence.toFixed(2)}  ${cut}`;
      })
    : [`    declined — ${attempt.reason}`];

  console.log(`\n[split] ${url}\n${lines.join("\n")}\n`);
}

/**
 * Works out where the surahs change and cuts the recording there.
 *
 * Bails out rather than guessing at every step: a recording that turns out to
 * hold one surah, a transcript that matches nothing, or a section the corpus
 * isn't sure of all end with the import falling back to a single track. A wrong
 * cut is much worse than no cut, since it silently mislabels both halves.
 */
async function attemptSplit(
  mp3: Buffer,
  durationSeconds: number,
): Promise<SplitAttempt> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-autosplit-"));
  const audioPath = path.join(dir, "audio.mp3");

  try {
    await fs.writeFile(audioPath, mp3);

    const transcript = await transcribeWithTimestamps(audioPath);
    if (!transcript) return NO_SPLIT("couldn't transcribe the recording");

    const sections = findSections(transcript);
    if (sections.length === 0) {
      return NO_SPLIT("the recitation didn't match the corpus");
    }
    if (sections.length === 1) {
      return NO_SPLIT("only one surah found — nothing to split");
    }

    const unsure = sections.filter((s) => s.confidence < MIN_SECTION_CONFIDENCE);
    if (unsure.length > 0) {
      return NO_SPLIT(
        `not confident enough about ${unsure.map((s) => s.surahName).join(", ")}`,
      );
    }

    // Land each cut on the pause the reciter leaves between surahs.
    const cuts = await snapCuts(
      audioPath,
      sections.slice(1).map((s) => s.startSeconds),
    );

    const plan = planSegments(
      cuts.map((c) => c.atSeconds),
      durationSeconds,
    );
    if (plan.length !== sections.length) {
      return NO_SPLIT("the detected sections were too short to cut");
    }

    const sliced = await sliceSegments(audioPath, plan, dir);

    const pieces: SplitPiece[] = [];
    for (const [i, segment] of sliced.entries()) {
      pieces.push({
        section: sections[i],
        audioUrl: await putObject(
          `audio/${randomUUID()}.mp3`,
          await fs.readFile(segment.filePath),
          "audio/mpeg",
        ),
        durationSeconds: segment.durationSeconds,
        startSeconds: segment.startSeconds,
        endSeconds: segment.endSeconds,
      });
    }

    return { pieces, cuts, reason: null };
  } catch (err) {
    console.error("auto-split failed", err);
    return NO_SPLIT("splitting failed");
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Runs `fn` with the audio available as a file on disk, cleaning up after.
 * Detection tools take paths, not buffers.
 */
async function withTempAudio<T>(
  mp3: Buffer,
  fn: (audioPath: string) => Promise<T>,
): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-detect-"));
  const audioPath = path.join(dir, "audio.mp3");

  try {
    await fs.writeFile(audioPath, mp3);
    return await fn(audioPath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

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
