/**
 * Turning an uploaded recording into tracks: check it, cut it, store it, file it.
 *
 * Lifted out of app/api/admin/upload/route.ts so that something other than a
 * route can run it — specifically scripts/import-worker.ts, which now drains
 * uploads as well as links. The deployed instance cannot run whisper at all
 * (512MB of RAM against a measured 383MB for the smallest useful model, beside
 * Next itself), so on Render an upload is staged to storage and queued, and the
 * machine at home does this part. Sibling of lib/import-pipeline.ts, and split
 * along the same seam: the route parses and validates, this runs.
 *
 * The order is load-bearing. The audio is judged before the database is
 * touched, because resolving the reciter *upserts* one by name — checking
 * afterwards left a new reciter profile behind every rejection, of exactly the
 * junk kind this library was once cleaned of, and one that pruning never
 * reaches because pruning runs on track deletion and no track was created. A
 * refused upload must cost nothing but the refusal.
 */
import { randomUUID } from "node:crypto";
import { cutRanges } from "@/lib/audio-edit";
import { measureAndLogLoudness } from "@/lib/audio-loudness";
import { probeDuration } from "@/lib/audio-trim";
import { isUnchecked, verifyRecitation, withAudioFile } from "@/lib/detect-audio";
import type { EditMap } from "@/lib/edit-map";
import { prisma } from "@/lib/prisma";
import { rejectionMessage } from "@/lib/recitation-check";
import { resolveReciter } from "@/lib/reciter-resolve";
import { splitRecording, type SplitPiece } from "@/lib/split-recording";
import { putObject } from "@/lib/storage";
import { formatTime } from "@/lib/types";
import { MAX_UPLOAD_SECONDS, tooLongMessage } from "@/lib/upload-limits";
import type { Track } from "@/app/generated/prisma/client";

export const AUDIO_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".wav": "audio/wav",
};

/** The Add form's fields, already parsed. What the queue stores as `options`. */
export type UploadBody = {
  title: string;
  reciterId?: string;
  reciterName?: string;
  surahName?: string | null;
  surahNumber?: number | null;
  ayahStart?: number | null;
  ayahEnd?: number | null;
  /** Stretches to cut, as offsets in the uploaded file. */
  excludeRanges?: { startSeconds: number; endSeconds: number }[] | null;
  splitOnUpload?: boolean;
  combineContinuations?: boolean;
  /** Lower-case, with the dot. Decides the stored content type and extension. */
  ext: string;
};

/** A refusal to accept the file, with the status a route should send it under. */
export type UploadRefusal = { error: string; status: number };

export type UploadPipelineResult = {
  ok: true;
  track: Track;
  tracks: Track[];
  split:
    | { applied: true; sections: { surahName: string; rakahs: number }[] }
    | { applied: false; reason: string | null }
    | null;
};

export type RunUploadOptions = {
  /** Create the tracks as drafts. Set by the worker: a queued upload runs with
   *  nobody watching, so its labels are reviewed before anyone else sees them —
   *  the same rule the queued import path follows. */
  holdForReview?: boolean;
};

/** What a split piece becomes on the Track row. Mirrors the import pipeline. */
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

/**
 * Everything that has to be true of the audio before any of it is kept.
 *
 * One pass over one temp file, before the first byte reaches storage and before
 * any transcode: an upload that is going to be turned away should cost the
 * refusal and nothing else.
 */
export async function inspectUpload(
  buffer: Buffer,
): Promise<{ durationSeconds: number } | UploadRefusal> {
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

/** Checks, cuts, stores and files an uploaded recording. */
export async function runUploadPipeline(
  buffer: Buffer,
  body: UploadBody,
  options: RunUploadOptions = {},
): Promise<UploadPipelineResult | UploadRefusal> {
  const publishedAt = options.holdForReview ? null : new Date();
  const ext = body.ext;

  const inspected = await inspectUpload(buffer);
  if ("error" in inspected) return inspected;

  // No honorific argument: a file upload has no caption or channel to have read
  // one from, so a typed name is the only source and resolveReciter reads that
  // off the name itself.
  const reciter = await resolveReciter(
    body.reciterId || undefined,
    body.reciterName || undefined,
  );
  if (!reciter) {
    return { error: "Pick an existing reciter or enter a new name.", status: 400 };
  }

  // A cut produces a second file, so the untouched upload is kept beside it:
  // `audioUrl` is only ever a render, and the editor works from the original.
  let audio: Buffer = buffer;
  let editMap: EditMap | null = null;
  // Already measured by inspectUpload, so the browser no longer has to fill it
  // in on first play. A cut replaces it with the edited length below.
  let durationSeconds = Math.round(inspected.durationSeconds);
  let originalAudioUrl: string | null = null;

  const excluding =
    body.excludeRanges && body.excludeRanges.length > 0 ? body.excludeRanges : null;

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
  const split = body.splitOnUpload
    ? await splitRecording(audio, audio, durationSeconds, {
        combine: body.combineContinuations ?? true,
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
              publishedAt,
              audioUrl: piece.audioUrl,
              durationSeconds: piece.durationSeconds,
              loudnessLufs: piece.loudnessLufs,
              truePeakDb: piece.truePeakDb,
            },
          }),
        ),
      ),
    );

    return {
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
    };
  }

  // Measured while the bytes are already in hand, and against what will
  // actually be played rather than what was uploaded. Uploads are the ones most
  // likely to be a phone capture, which is exactly what levelling is for.
  const loudness = await measureAndLogLoudness(audio, body.title, editMap ? ".mp3" : ext);

  const audioUrl = await putObject(
    // Cutting re-muxes to mp3, so keeping the original extension would lie.
    `audio/${randomUUID()}${editMap ? ".mp3" : ext}`,
    audio,
    editMap ? "audio/mpeg" : (AUDIO_TYPES[ext] ?? "application/octet-stream"),
  );

  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      title: body.title,
      surahName: body.surahName || null,
      surahNumber: body.surahNumber ?? null,
      ayahStart: body.ayahStart ?? null,
      ayahEnd: body.ayahEnd ?? null,
      publishedAt,
      audioUrl,
      originalAudioUrl,
      editMap: editMap ?? undefined,
      durationSeconds,
      loudnessLufs: loudness?.lufs ?? null,
      truePeakDb: loudness?.truePeakDb ?? null,
    },
  });

  return {
    ok: true,
    track,
    tracks: [track],
    // Present but not applied when a split was asked for and declined, so the
    // form can say why rather than silently uploading one track.
    split: split ? { applied: false, reason: split.reason } : null,
  };
}
