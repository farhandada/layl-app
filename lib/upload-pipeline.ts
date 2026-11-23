/**
 * Turning an uploaded recording into tracks: check it, cut it, store it, file it.
 *
 * Lifted out of app/api/admin/upload/route.ts so that something other than a
 * route can run it — specifically scripts/import-worker.ts, which now drains
 * uploads as well as links. The deployed instance cannot run whisper in any
 * useful time (a quarter-vCPU at baseline, measured transcribing 30 seconds of
 * audio in 337), so there an upload is staged to storage and queued, and a
 * faster machine does this part. Sibling of lib/import-pipeline.ts, and split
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
import { analyseLeadingSilence, probeDuration } from "@/lib/audio-trim";
import {
  isUnchecked,
  transcribeWithTimestamps,
  type TranscriptSegment,
  verifyRecitation,
  whisperAvailable,
  withAudioFile,
} from "@/lib/detect-audio";
import {
  SECTION_FLOOR_SECONDS,
  findSections,
  reattributeInterludes,
  type SurahSection,
} from "@/lib/detect-boundaries";
import { runDetectionChain, type ChainOutcome } from "@/lib/detect-chain";
import { needsReview } from "@/lib/needs-review";
import { keepRanges, type EditMap } from "@/lib/edit-map";
import { prisma } from "@/lib/prisma";
import { rangeThatFits } from "@/lib/surahs";
import { rejectionMessage } from "@/lib/recitation-check";
import { resolveReciter } from "@/lib/reciter-resolve";
import { splitRecording, type SplitPiece } from "@/lib/split-recording";
import { PipelineRollback } from "@/lib/pipeline-rollback";
import { planTalkTrim, type TalkTrim } from "@/lib/talk-trim";
import { measuredFatihahCuts, mergeRanges, rangeFromMeasured } from "@/lib/auto-cleanup";
import type { GuardWord } from "@/lib/talk-trim-guard";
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
  /**
   * Optional, the same way a queued link's is (see QueuedImportBody).
   *
   * Left out, the recording names itself: the detection chain runs below and
   * what it finds becomes the label, or the track lands in Needs tagging
   * saying nothing rather than guessing. That is the whole point of being
   * allowed to upload without one — on a phone, typing the surah means
   * waiting for the form's own detection to come back first, and the file is
   * already in hand.
   */
  title?: string;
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
  /**
   * Trim the talk (or, without whisper, the silence) off the front and back.
   * Same default and same meaning as the import form's checkbox — see
   * runUploadPipeline for why a phone recording needs this as much as a link.
   */
  trimSilence?: boolean;
  /**
   * Whether to transcribe the recording. Same meaning and same default as the
   * import form's `analyzeAudio` — see ImportBody, which carries the reasoning.
   * Off, this takes the identical path a whisper-less server already took.
   */
  analyzeAudio?: boolean;
  /** Lower-case, with the dot. Decides the stored content type and extension. */
  ext: string;
};

/** A refusal to accept the file, with the status a route should send it under. */
export type UploadRefusal = { error: string; status: number };

export type UploadPipelineResult = {
  ok: true;
  track: Track;
  tracks: Track[];
  trim: { applied: boolean; offsetSeconds: number; reason: string | null } | null;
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
  // Whatever this run stores is taken back if it fails before the Track row
  // exists — see lib/pipeline-rollback.ts.
  const rollback = new PipelineRollback();
  try {
    return await uploadPipeline(buffer, body, options, rollback);
  } catch (err) {
    await rollback.undo();
    throw err;
  }
}

async function uploadPipeline(
  buffer: Buffer,
  body: UploadBody,
  options: RunUploadOptions,
  rollback: PipelineRollback,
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
  rollback.reciter(reciter);

  // A cut produces a second file, so the untouched upload is kept beside it:
  // `audioUrl` is only ever a render, and the editor works from the original.
  let audio: Buffer = buffer;
  let editMap: EditMap | null = null;
  // Already measured by inspectUpload, so the browser no longer has to fill it
  // in on first play. A cut replaces it with the edited length below.
  let durationSeconds = Math.round(inspected.durationSeconds);
  // The length of what was uploaded, which a cut below does not change. The
  // transcript and the sections read off it describe *that* recording, so
  // anything judging them has to be told the same length — the identical
  // reason lib/import-pipeline.ts keeps `sectionsDuration` apart.
  const sourceDurationSeconds = durationSeconds;
  let originalAudioUrl: string | null = null;
  let trim: { applied: boolean; offsetSeconds: number; reason: string | null } | null = null;
  // What the CTC model measured, kept for the range below, and what was cut.
  let measuredWords: GuardWord[] | null = null;
  let removedRanges: { startSeconds: number; endSeconds: number }[] = [];

  // Not when splitting, the same rule the import pipeline keeps: the split
  // works on the whole recording and drops each Fatihah per piece itself, so
  // a cut made first stored an original the pieces never reference — a whole
  // recording's worth of R2 nothing points at. The form hides the box when
  // Split is ticked but kept sending what was ticked before.
  const excluding =
    !body.splitOnUpload && body.excludeRanges && body.excludeRanges.length > 0
      ? body.excludeRanges
      : null;

  /**
   * The whole-file transcript, read at most once and only if something asks.
   *
   * Two things want it now — the talk trim, and the label when none was typed
   * — and transcribing a recitation is by far the most expensive thing in this
   * function. Lazy so a titled upload with the trim off still never pays for
   * one; cached so an untitled upload that also trims doesn't pay twice.
   * `undefined` is "not asked yet" and `null` is "asked, and there is none",
   * which is why the two are not collapsed.
   */
  let transcript: TranscriptSegment[] | null | undefined;
  const readTranscript = async (): Promise<TranscriptSegment[] | null> => {
    if (transcript === undefined) {
      transcript = (await whisperAvailable())
        ? await withAudioFile(buffer, transcribeWithTimestamps)
        : null;
    }
    return transcript;
  };

  /** The same, for the sections the transcript divides into. */
  let sections: SurahSection[] | null | undefined;
  const readSections = async (): Promise<SurahSection[] | null> => {
    if (sections === undefined) {
      const segments = await readTranscript();
      sections = segments
        ? reattributeInterludes(
            segments,
            findSections(segments, { minSectionSeconds: SECTION_FLOOR_SECONDS }),
            sourceDurationSeconds,
          )
        : null;
    }
    return sections;
  };

  if (excluding) {
    const cut = await cutRanges(buffer, excluding);
    if (cut) {
      audio = cut.mp3;
      editMap = cut.editMap;
      durationSeconds = cut.durationSeconds;
      originalAudioUrl = await rollback.put(
        `audio/${randomUUID()}-original${ext}`,
        buffer,
        AUDIO_TYPES[ext] ?? "application/octet-stream",
      );
    }
  } else if (!body.splitOnUpload && body.trimSilence !== false) {
    // Skipped when splitting: splitRecording drops every Fatihah occurrence
    // and any silence itself, per piece, once it has cut the recording up —
    // trimming the whole file first would only shift the offsets it then has
    // to cut against.
    //
    // A phone recording is exactly the case the talk trim was built for: it
    // opens with a takbir and fumbling with the phone, not a YouTube channel's
    // subscribe pitch, but it's speech either way and the plain silence scan
    // below can't see it. Same trade as the import form: replace rather than
    // stack, since a talk-trimmed offset and a silence-trimmed offset would
    // both be measuring the same untouched recording.
    //
    // Falls back to the plain silence trim when whisper isn't on this
    // machine — checked, not assumed, the same as the import pipeline. In
    // practice this route only calls in when whisper is available (the route
    // queues the upload otherwise), so the fallback exists for the worker and
    // for callers that don't make that check themselves.
    // `analyzeAudio: false` lands here the same way a missing whisper does —
    // the plain silence scan below, which reads the waveform rather than the
    // words and costs a fraction of the time.
    const talkTrimPossible =
      body.analyzeAudio !== false && (await whisperAvailable());

    let cutSeconds: { startSeconds: number; endSeconds: number }[] = [];
    let declinedReason: string | null = null;

    if (talkTrimPossible) {
      const segments = await readTranscript();
      const heard = await readSections();
      if (segments && heard) {
        const talkTrim = planTalkTrim({
          segments,
          sections: heard,
          durationSeconds,
        });
        // And every Al-Fatihah, where its edges can be measured — see
        // lib/auto-cleanup.ts for when that is and why not otherwise.
        const measured = await measuredFatihahCuts(
          buffer,
          segments,
          durationSeconds,
          body.surahNumber,
          talkTrim.excludeRanges,
          talkTrim.surahNumber,
        );
        const fatihahCuts = measured.cuts;
        cutSeconds = mergeRanges([...measured.talkCuts, ...fatihahCuts]);
        measuredWords = measured.words;
        removedRanges = cutSeconds;
        declinedReason = cutSeconds.length > 0 ? null : talkTrim.declinedReason;
        logTalkTrim(label(body), talkTrim);
        if (talkTrim.excludeRanges.length > 0) {
          console.log(
            `[talk-trim] measured: ${measured.talkCuts.length ? measured.talkCuts.map((r) => `cut ${r.startSeconds.toFixed(1)}-${r.endSeconds.toFixed(1)}s`).join(", ") : "nothing cut"}`,
          );
        }
        if (fatihahCuts.length > 0) {
          console.log(
            `[cleanup] ${label(body)}\n    removed ${fatihahCuts.length} Al-Fatihah: ` +
              fatihahCuts.map((r) => `${r.startSeconds.toFixed(1)}-${r.endSeconds.toFixed(1)}s`).join(", "),
          );
        }
      } else {
        declinedReason = "couldn't transcribe the recording";
      }
    } else {
      const analysis = await withAudioFile(buffer, analyseLeadingSilence);
      if (analysis.offsetSeconds > 0) {
        cutSeconds = [{ startSeconds: 0, endSeconds: analysis.offsetSeconds }];
      } else {
        declinedReason = analysis.skippedReason ?? null;
      }
    }

    if (cutSeconds.length > 0) {
      // durationSeconds is rounded, so a cut reaching the end would otherwise
      // stop short and leave a fraction of a second of talk audible — see the
      // identical comment in lib/import-pipeline.ts.
      const ranges = cutSeconds.map((r) =>
        r.endSeconds >= durationSeconds ? { ...r, endSeconds: durationSeconds + 1 } : r,
      );
      const cut = await cutRanges(buffer, ranges);
      if (cut) {
        audio = cut.mp3;
        editMap = cut.editMap;
        durationSeconds = cut.durationSeconds;
        originalAudioUrl = await rollback.put(
          `audio/${randomUUID()}-original${ext}`,
          buffer,
          AUDIO_TYPES[ext] ?? "application/octet-stream",
        );
        // Same "how much came off the front" the manual editor reports
        // (app/api/tracks/[id]/edit/route.ts) and the import pipeline's copy
        // of this now matches — read off the render rather than off
        // cutSeconds directly, since a tail-only cut must still report 0 here
        // rather than the tail's own start time.
        trim = {
          applied: true,
          offsetSeconds: keepRanges(cut.editMap, cut.durationSeconds)[0]?.start ?? 0,
          reason: null,
        };
      }
    } else {
      trim = { applied: false, offsetSeconds: 0, reason: declinedReason };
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
    for (const piece of split.pieces) rollback.remember(piece.audioUrl);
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
      // Splitting skipped the trim above (see the branch that guards it), so
      // there's nothing to report — each piece is already cut to its surah.
      trim: null,
      split: {
        applied: true,
        sections: split.pieces.map((p) => ({
          surahName: p.group?.surahName ?? "Unidentified piece",
          rakahs: p.group?.sections.length ?? 1,
        })),
      },
    };
  }

  /**
   * What the recitation says it is, when the form didn't say.
   *
   * Only runs when nothing was typed at all. A typed surah is a human's answer
   * and already outranks the audio everywhere else in this codebase; running
   * the chain to second-guess it would also buy a full transcription for every
   * upload, which is the one cost here that scales with the length of the
   * recitation.
   *
   * No `audioPath` and no OCR, unlike the import chain's call: a transcript we
   * already hold answers the range as well as the surah (the chain's own
   * transcription stops at MAX_TRANSCRIBE_SECONDS and has to withhold it), and
   * an uploaded file has no video behind it to read captions off. With
   * `analyzeAudio: false` there is nothing to ask at all — the upload was
   * explicitly told not to listen — so the track lands in Needs tagging, which
   * is the honest answer rather than a failure.
   */
  const unlabelled = !body.surahNumber && !(body.title ?? "").trim();
  let detection: ChainOutcome | null = null;
  if (unlabelled) {
    const segments = body.analyzeAudio !== false ? await readTranscript() : null;
    detection = segments
      ? await runDetectionChain({
          providedAyahStart: body.ayahStart ?? null,
          providedAyahEnd: body.ayahEnd ?? null,
          providedMethod: "manual",
          durationSeconds: sourceDurationSeconds,
          allowOcr: false,
          transcript: segments,
        })
      : null;
    if (detection?.note) console.log(`[upload] ${detection.note}`);
  }

  /**
   * The structural check, applied only to a label the audio chose.
   *
   * `needsReview` catches what confidence cannot — a section far too long for
   * the ayat it claims — and that is exactly the risk of auto-applying a label
   * nobody looked at. It is deliberately not run over a surah someone typed
   * in: there it would overrule a human with a heuristic, and an upload that
   * has always published clean would start arriving in Needs tagging.
   */
  const review =
    detection && detection.surahNumber
      ? needsReview({
          sections: (await readSections()) ?? [],
          durationSeconds: sourceDurationSeconds,
          segments: await readTranscript(),
          detection,
        })
      : { needsReview: false, reasons: [] };
  if (review.needsReview) {
    console.log(`[upload] needs review\n  ${review.reasons.join("\n  ")}`);
  }

  // Measured while the bytes are already in hand, and against what will
  // actually be played rather than what was uploaded. Uploads are the ones most
  // likely to be a phone capture, which is exactly what levelling is for.
  const loudness = await measureAndLogLoudness(
    audio,
    label(body, detection),
    editMap ? ".mp3" : ext,
  );

  const audioUrl = await rollback.put(
    // Cutting re-muxes to mp3, so keeping the original extension would lie.
    `audio/${randomUUID()}${editMap ? ".mp3" : ext}`,
    audio,
    editMap ? "audio/mpeg" : (AUDIO_TYPES[ext] ?? "application/octet-stream"),
  );

  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      // Typed first, then the surah it was filed under, then what the audio
      // worked out — the same order as every other field here, and the same
      // order lib/import-pipeline.ts applies to an untitled queued link. The
      // placeholder is never a guess: a track detection couldn't name is one
      // to tag by hand, and `needsReview` below is what puts it in that queue.
      title:
        (body.title ?? "").trim() ||
        body.surahName ||
        detection?.surahName ||
        "Untitled recitation",
      surahName: body.surahName || detection?.surahName || null,
      surahNumber: body.surahNumber ?? detection?.surahNumber ?? null,
      // Dropped, not clamped, when the surah can't hold it: see `rangeThatFits`.
      // Widened to what the measured words heard, unless somebody typed it
      // (lib/talk-trim-guard.ts, widenToMeasured).
      ...(body.ayahStart != null
        ? rangeThatFits(body.surahNumber ?? detection?.surahNumber ?? null, body.ayahStart, body.ayahEnd ?? null)
        : rangeFromMeasured(
            body.surahNumber ?? detection?.surahNumber ?? null,
            rangeThatFits(
              body.surahNumber ?? detection?.surahNumber ?? null,
              detection?.ayahStart ?? null,
              detection?.ayahEnd ?? null,
            ),
            measuredWords,
            removedRanges,
          )),
      detectionMethod: detection?.method ?? null,
      detectionConfidence: detection?.confidence ?? null,
      // Only ever true for a label nobody typed: a low score, a structurally
      // implausible section, or nothing identified at all. An upload whose
      // surah was picked on the form publishes exactly as it always has.
      needsReview: detection
        ? detection.needsReview || review.needsReview
        : false,
      publishedAt,
      audioUrl,
      originalAudioUrl,
      editMap: editMap ?? undefined,
      trimOffsetSeconds: trim?.applied ? trim.offsetSeconds : null,
      durationSeconds,
      loudnessLufs: loudness?.lufs ?? null,
      truePeakDb: loudness?.truePeakDb ?? null,
    },
  });

  return {
    ok: true,
    track,
    tracks: [track],
    trim,
    // Present but not applied when a split was asked for and declined, so the
    // form can say why rather than silently uploading one track.
    split: split ? { applied: false, reason: split.reason } : null,
  };
}

/**
 * What to call this recording in a log line.
 *
 * An upload has no source URL to fall back on the way an import does, and by
 * the time the trim runs the title may genuinely not be known yet — so the
 * detected surah is used where there is one, and a plain placeholder where
 * there isn't. Only ever a label: nothing is stored from here.
 */
function label(body: UploadBody, detection?: ChainOutcome | null): string {
  return (
    (body.title ?? "").trim() ||
    body.surahName ||
    detection?.surahName ||
    "untitled upload"
  );
}

/**
 * What the talk trim decided, so a wrong cut can be recognised in the log
 * rather than only in the audio. Mirrors lib/import-pipeline.ts, keyed by
 * title rather than a source URL since an upload has no link to log.
 */
function logTalkTrim(title: string, plan: TalkTrim): void {
  if (process.env.NODE_ENV === "production") return;

  const kept = plan.recitation;
  const lines =
    plan.declinedReason || !kept
      ? [`    declined — ${plan.declinedReason ?? "no recitation located"}`]
      : [
          ...plan.excludeRanges.map(
            (r) =>
              `    planned ${formatTime(r.startSeconds)}-${formatTime(r.endSeconds)}` +
              ` (${Math.round(r.endSeconds - r.startSeconds)}s)`,
          ),
          `    kept ${formatTime(kept.startSeconds)}-${formatTime(kept.endSeconds)}`,
        ];

  console.log(`\n[talk-trim] ${title}\n${lines.join("\n")}\n`);
}
