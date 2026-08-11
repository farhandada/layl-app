import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cutRanges } from "@/lib/audio-edit";
import { probeDuration } from "@/lib/audio-trim";
import type { EditMap } from "@/lib/edit-map";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { measureAndLogLoudness } from "@/lib/audio-loudness";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { putObject, StorageQuotaExceededError } from "@/lib/storage";
import { splitRecording, type SplitPiece } from "@/lib/split-recording";
import { formatTime } from "@/lib/types";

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

const ALLOWED_EXT = new Set([".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav"]);
const MAX_BYTES = 300 * 1024 * 1024;

const AUDIO_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".wav": "audio/wav",
};

/** Writes a buffer out just long enough to ask ffprobe how long it runs. */
async function probeBufferDuration(buffer: Buffer): Promise<number> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-probe-"));
  const filePath = path.join(dir, "audio");
  try {
    await fs.writeFile(filePath, buffer);
    return await probeDuration(filePath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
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
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_BYTES / 1024 / 1024}MB).` },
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

  const reciterId = String(form.get("reciterId") ?? "").trim();
  const reciterName = String(form.get("reciterName") ?? "").trim();
  const reciter = reciterId
    ? await prisma.reciter.findUnique({
        where: { id: reciterId },
        select: { id: true },
      })
    : reciterName
      ? await prisma.reciter.upsert({
          where: { name: reciterName },
          create: { name: reciterName },
          update: {},
          select: { id: true },
        })
      : null;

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

  const buffer = Buffer.from(await file.arrayBuffer());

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
  let durationSeconds = 0;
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

  // Splitting needs to know how long the file runs before it can build a
  // piece per surah; the plain path below is fine leaving this at 0 and
  // letting the browser fill it in on first play.
  if (splitOnUpload && durationSeconds === 0) {
    durationSeconds = Math.round(await probeBufferDuration(audio));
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
