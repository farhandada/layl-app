import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { cutRanges } from "@/lib/audio-edit";
import { probeDuration } from "@/lib/audio-trim";
import { isUnchecked, verifyRecitation, withAudioFile } from "@/lib/detect-audio";
import type { EditMap } from "@/lib/edit-map";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { resolveReciter } from "@/lib/reciter-resolve";
import { measureAndLogLoudness } from "@/lib/audio-loudness";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { rejectionMessage } from "@/lib/recitation-check";
import { putObject, StorageQuotaExceededError } from "@/lib/storage";
import { splitRecording, type SplitPiece } from "@/lib/split-recording";
import { formatTime } from "@/lib/types";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_SECONDS,
  tooLongMessage,
} from "@/lib/upload-limits";

/** What a split piece becomes on the Track row. Mirrors the import route. */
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
export const maxDuration = 600;

const ALLOWED_EXT = new Set<string>(ALLOWED_UPLOAD_EXTENSIONS);

const AUDIO_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".wav": "audio/wav",
};

/** A refusal to accept the file at all, with the status to send it under. */
type Refusal = { error: string; status: number };

/**
 * Everything that has to be true of the audio before any of it is kept.
 *
 * One pass over one temp file, before the first byte reaches storage and before
 * any transcode: an upload that is going to be turned away should cost the
 * refusal and nothing else.
 */
async function inspect(
  buffer: Buffer,
): Promise<{ durationSeconds: number } | Refusal> {
  return withAudioFile(buffer, async (audioPath) => {
    let durationSeconds: number;
    try {
      durationSeconds = await probeDuration(audioPath);
    } catch {
      return { error: "That file couldn't be read as audio.", status: 400 };
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      return { error: "That file couldn't be read as audio.", status: 400 };
    }
    if (durationSeconds > MAX_UPLOAD_SECONDS) {
      return { error: tooLongMessage(durationSeconds), status: 413 };
    }

    const verdict = await verifyRecitation(audioPath, durationSeconds);

    // "Couldn't check" is not "not recitation", and the two must not be
    // reported as the same thing. Refused either way: a library that only holds
    // Qur'an can't be kept that way by a check that quietly stops running. The
    // deployment note in the Dockerfile is what keeps this from firing. The
    // reason comes with the verdict rather than being re-guessed afterwards.
    if (isUnchecked(verdict)) {
      return {
        error: `Uploads can't be checked right now, so nothing was added. ${verdict.message}`,
        status: 503,
      };
    }
    if (!verdict.ok) {
      return { error: rejectionMessage(verdict), status: 422 };
    }

    return { durationSeconds };
  });
}

/** Uploads are slow and large; this is well above any human pace. */
const UPLOAD_LIMIT = 20;
const UPLOAD_WINDOW_SECONDS = 60 * 10;

export async function POST(req: Request) {
  const limit = rateLimit(clientKey(req), UPLOAD_LIMIT, UPLOAD_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    return await handleUpload(req);
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 507 });
    }
    throw err;
  }
}

async function handleUpload(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose an audio file" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024}MB).` },
      { status: 413 },
    );
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json(
      { error: `Unsupported file type "${ext || "unknown"}".` },
      { status: 400 },
    );
  }

  const title = String(form.get("title") ?? "").trim();
  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  /**
   * The audio is judged before the database is touched.
   *
   * Order matters here, not just tidiness: resolving the reciter *upserts* one
   * by name, so checking the audio afterwards left a brand new reciter profile
   * behind every time a recording was turned away — a row with no tracks, of
   * exactly the junk kind this app already went through a cleanup to be rid of,
   * and one that reciter pruning never reaches because pruning runs when a
   * track is deleted and no track was ever created. A refused upload must cost
   * nothing but the refusal.
   */
  const buffer = Buffer.from(await file.arrayBuffer());

  const inspected = await inspect(buffer);
  if ("error" in inspected) {
    return NextResponse.json(
      { error: inspected.error },
      { status: inspected.status },
    );
  }

  const reciterId = String(form.get("reciterId") ?? "").trim();
  const reciterName = String(form.get("reciterName") ?? "").trim();
  // No honorific argument: a file upload has no caption or channel to have read
  // one from, so a typed name is the only source and resolveReciter reads that
  // off the name itself.
  const reciter = await resolveReciter(
    reciterId || undefined,
    reciterName || undefined,
  );

  if (!reciter) {
    return NextResponse.json(
      { error: "Pick an existing reciter or enter a new name." },
      { status: 400 },
    );
  }

  const surahNameRaw = String(form.get("surahName") ?? "").trim();
  const surahNumberRaw = String(form.get("surahNumber") ?? "").trim();
  const surahNumber = surahNumberRaw ? Number(surahNumberRaw) : null;
  if (
    surahNumber !== null &&
    (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114)
  ) {
    return NextResponse.json(
      { error: "Surah number must be between 1 and 114." },
      { status: 400 },
    );
  }

  const parseAyah = (key: string): number | null => {
    const raw = String(form.get(key) ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 286 ? n : null;
  };
  const { ayahStart, ayahEnd } = normalizeAyahRange(
    parseAyah("ayahStart"),
    parseAyah("ayahEnd"),
  );

  /**
   * Every Al-Fatihah opening to cut out, as offsets in the uploaded file.
   *
   * Same contract as the import route: the Add form ran detection before this
   * was submitted, so it sends the ranges rather than making the server
   * transcribe the whole recording again to rediscover them. A Taraweeh
   * recording says Fatihah once per rakah, not once, hence a list.
   */
  const excludeRaw = String(form.get("excludeRanges") ?? "").trim();
  let excluding: { startSeconds: number; endSeconds: number }[] | null = null;
  if (excludeRaw) {
    try {
      const parsed = JSON.parse(excludeRaw) as unknown;
      if (Array.isArray(parsed)) {
        const ranges = parsed
          .map((r) => {
            const start = Number((r as Record<string, unknown>)?.startSeconds);
            const end = Number((r as Record<string, unknown>)?.endSeconds);
            return Number.isFinite(start) && Number.isFinite(end) && end > start
              ? { startSeconds: start, endSeconds: end }
              : null;
          })
          .filter((r): r is { startSeconds: number; endSeconds: number } => r !== null);
        if (ranges.length > 0) excluding = ranges;
      }
    } catch {
      // A malformed range means no cut rather than a failed upload.
    }
  }

  const splitOnUpload = String(form.get("splitOnUpload") ?? "") === "true";
  const combineRaw = String(form.get("combineContinuations") ?? "");
  const combineContinuations = combineRaw ? combineRaw === "true" : true;

  // A cut produces a second file, so the untouched upload is kept beside it:
  // `audioUrl` is only ever a render, and the editor works from the original.
  let audio: Buffer = buffer;
  let editMap: EditMap | null = null;
  // Already measured by `inspect` above, so the browser no longer has to fill
  // it in on first play. A cut replaces it with the edited length below.
  let durationSeconds = Math.round(inspected.durationSeconds);
  let originalAudioUrl: string | null = null;

  if (excluding) {
    const cut = await cutRanges(buffer, excluding);
    if (cut) {
      audio = cut.mp3;
      editMap = cut.editMap;
      durationSeconds = cut.durationSeconds;
      originalAudioUrl = await putObject(
        `audio/${randomUUID()}-original${ext}`,
        buffer,
        AUDIO_TYPES[ext] ?? "application/octet-stream",
      );
    }
  }

  // An upload has no yt-dlp re-transcode to avoid: `audio` is already the
  // least-encoded copy there is, so it doubles as both buffers.
  const split = splitOnUpload
    ? await splitRecording(audio, audio, durationSeconds, { combine: combineContinuations })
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
              durationSeconds: piece.durationSeconds,
              loudnessLufs: piece.loudnessLufs,
              truePeakDb: piece.truePeakDb,
            },
          }),
        ),
      ),
    );

    return NextResponse.json({
      ok: true,
      track: tracks[0],
      tracks,
      split: {
        applied: true,
        sections: split.pieces.map((p) => ({
          surahName: p.group?.surahName ?? "Unidentified piece",
          rakahs: p.group?.sections.length ?? 1,
        })),
      },
    });
  }

  // Measured while the bytes are already in hand, and against what will
  // actually be played rather than what was uploaded. Uploads are the ones most
  // likely to be a phone capture, which is exactly what levelling is for.
  const loudness = await measureAndLogLoudness(
    audio,
    title,
    editMap ? ".mp3" : ext,
  );

  const audioUrl = await putObject(
    // Cutting re-muxes to mp3, so keeping the original extension would lie.
    `audio/${randomUUID()}${editMap ? ".mp3" : ext}`,
    audio,
    editMap ? "audio/mpeg" : (AUDIO_TYPES[ext] ?? "application/octet-stream"),
  );

  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      title,
      surahName: surahNameRaw || null,
      surahNumber,
      ayahStart,
      ayahEnd,
      audioUrl,
      originalAudioUrl,
      editMap: editMap ?? undefined,
      // Known once something has been cut; otherwise the browser fills it in
      // when the file first plays.
      durationSeconds,
      loudnessLufs: loudness?.lufs ?? null,
      truePeakDb: loudness?.truePeakDb ?? null,
    },
  });

  return NextResponse.json({
    ok: true,
    track,
    tracks: [track],
    // Present but not applied when a split was asked for and declined, so the
    // form can say why rather than silently uploading one track.
    split: split ? { applied: false, reason: split.reason } : null,
  });
}
