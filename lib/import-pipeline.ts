import { randomUUID } from "node:crypto";
import { findTrackFromSource } from "@/lib/source-lookup";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { cutRanges } from "@/lib/audio-edit";
import { keepRanges, type EditMap } from "@/lib/edit-map";
import { runDetectionChain } from "@/lib/detect-chain";
import {
  isUnchecked,
  verifyRecitation,
  whisperAvailable,
  withAudioFile,
} from "@/lib/detect-audio";
import { planTalkTrim, type TalkTrim } from "@/lib/talk-trim";
import { captionIsATitle, normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { reciterIsResolvable, resolveReciter } from "@/lib/reciter-resolve";
import { measureAndLogLoudness } from "@/lib/audio-loudness";
import { rejectionMessage } from "@/lib/recitation-check";
import { StorageQuotaExceededError } from "@/lib/storage";
import { PipelineRollback } from "@/lib/pipeline-rollback";
import { COVER_SHORT_EDGE, shrinkImage } from "@/lib/image-shrink";
import { splitRecording, type SplitAttempt, type SplitPiece } from "@/lib/split-recording";
import {
  detectFromTranscript,
  transcribeWithTimestamps,
  type TranscriptSegment,
} from "@/lib/detect-audio";
import { rangeThatFits, surahName } from "@/lib/surahs";
import { measuredFatihahCuts, mergeRanges, rangeFromMeasured } from "@/lib/auto-cleanup";
import type { GuardWord } from "@/lib/talk-trim-guard";
import {
  SECTION_FLOOR_SECONDS,
  findSections,
  reattributeInterludes,
} from "@/lib/detect-boundaries";
import { needsReview } from "@/lib/needs-review";
import { formatTime } from "@/lib/types";
import type { Track } from "@/app/generated/prisma/client";
import {
  ExtractError,
  extractAudio,
  fetchThumbnail,
  validateSourceUrl,
} from "@/lib/extract";

export { ExtractError, StorageQuotaExceededError };

/**
 * The Add form's options, as one schema shared by the import route, the
 * import queue (which stores a job's `options` as this exact JSON), and the
 * worker that eventually runs it — see ImportJob in prisma/schema.prisma.
 * One definition rather than three keeps them from drifting apart.
 */
export const ImportBody = z.object({
  url: z.string().trim().min(1),
  /**
   * Optional since Nov 2026. Left out, the recitation names itself after the
   * surah it is identified as — which is what a title was nearly always going
   * to be, and what the Add form could not offer until the caption or the
   * surah picker had supplied one: a TikTok captioned in hashtags stopped at
   * "Add a title first", for a track the audio was about to name.
   */
  title: z.string().trim().min(1).max(300).optional(),
  reciterId: z.string().trim().min(1).optional(),
  reciterName: z.string().trim().min(1).max(120).optional(),
  /**
   * The title the source used to address a *new* reciter, as confirmed in the
   * form. Ignored for an existing one — see resolveReciter.
   */
  reciterHonorific: z.string().trim().min(1).max(40).optional(),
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
   * Whether to transcribe the recording at all.
   *
   * This is the expensive step — the whole file through whisper — and it is
   * the only one whose cost scales with how long the recitation is. Four
   * things read that transcript: the ayah range, the talk trim, the split,
   * and the plausibility half of needs-review.
   *
   * Off is safe rather than degraded, and only because the null-transcript
   * path already existed for a server without whisper: the talk trim falls
   * back to the plain silence trim, needs-review keeps the chain's own
   * confidence and drops the structural check, and the range stays whatever
   * the form supplied. Nothing here starts guessing in its absence.
   *
   * Defaults on, because a recording whose range nobody typed in has nothing
   * else to answer it. Turned off it is worth real minutes on a small vCPU,
   * which is the whole reason it's a choice and not a constant.
   */
  analyzeAudio: z.boolean().default(true),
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
export type ImportBody = z.infer<typeof ImportBody>;

/**
 * The same body as queued, where the title may be missing.
 *
 * The queue is reached precisely when this server couldn't probe the link, so
 * there was nothing to prefill the title from and nothing detection could
 * offer either — the phone knows the URL and the reciter, and that's all.
 * The worker probes from its own connection and fills the gap before running
 * the pipeline, so this is a hole in what's *known yet*, not a second body
 * shape: it is derived from ImportBody so the two cannot drift, and the
 * worker validates against the full schema once the title exists.
 *
 * Asking for the surah here instead would cost more than it saves — a
 * hand-picked surah is stored as `surahSource: "manual"`, which switches the
 * audio detection chain off for that import.
 */
export const QueuedImportBody = ImportBody.partial({ title: true });
export type QueuedImportBody = z.infer<typeof QueuedImportBody>;

/**
 * A rejection the caller should show to the user, as opposed to a bug.
 * Carries the HTTP status the route responded with historically, though a
 * caller that isn't a route (the worker) is free to ignore it.
 */
export class ImportRejectedError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type ImportPipelineResult = {
  ok: true;
  track: Track;
  tracks: Track[];
  trim: Awaited<ReturnType<typeof extractAudio>>["trim"];
  detection?: Awaited<ReturnType<typeof runDetectionChain>>;
  split: {
    applied: boolean;
    reason?: string | null;
    sections?: { surahName: string; rakahs: number }[];
  } | null;
  /**
   * What was taken out unasked, for the form to say so. Null when nothing
   * was: a cut nobody is told about is one nobody knows to undo.
   */
  cleanup?: { fatihahs: number; seconds: number } | null;
};

export type RunImportOptions = {
  /**
   * Create the track as a draft rather than publishing it.
   *
   * Set by the worker, and only by the worker: a queued import runs with
   * nobody watching, and detection is wrong often enough that publishing its
   * guess unattended is how wrong labels reach everyone. An interactive
   * import had a human filling in the form, so it publishes as before.
   */
  holdForReview?: boolean;
};

/**
 * The whole import pipeline: download, verify it's recitation, resolve the
 * reciter, optionally cut/split, store, detect, create the Track. Shared
 * between app/api/admin/import/route.ts (the deployed app — works for
 * TikTok/Instagram, which don't fight back the way YouTube does) and
 * scripts/import-worker.ts
 * (runs on a residential connection, for sources that do). Identical either
 * way; only the machine executing it differs, which is the whole point.
 */
export async function runImportPipeline(
  rawUrl: string,
  body: QueuedImportBody,
  options: RunImportOptions = {},
): Promise<ImportPipelineResult> {
  // Whatever this run stores is taken back if it fails before the Track row
  // exists — see lib/pipeline-rollback.ts.
  const rollback = new PipelineRollback();
  try {
    return await importPipeline(rawUrl, body, options, rollback);
  } catch (err) {
    await rollback.undo();
    throw err;
  }
}

async function importPipeline(
  rawUrl: string,
  body: QueuedImportBody,
  options: RunImportOptions,
  rollback: PipelineRollback,
): Promise<ImportPipelineResult> {
  // Draft or live. A draft is stored and playable but stays out of every
  // browse query until someone confirms its labels — see Track.publishedAt.
  const publishedAt = options.holdForReview ? null : new Date();
  const sourceUrl = validateSourceUrl(rawUrl);

  // findFirst, not findUnique: a source that was split has one row per surah,
  // all sharing this URL. Any of them means the link is already imported.
  // However the link was spelled when it was first added — see lib/source-lookup.ts.
  const existing = await findTrackFromSource(sourceUrl);
  if (existing) {
    throw new ImportRejectedError("That link is already in your library.", 409);
  }

  // Checked before spending minutes on a download, but deliberately not
  // *created* until the download has been checked — see reciterIsResolvable.
  if (!(await reciterIsResolvable(body.reciterId, body.reciterName))) {
    throw new ImportRejectedError("Pick an existing reciter or enter a new name.", 400);
  }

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

  // The transcript-based trim replaces the silence one where it can run, so
  // the decision has to be made *here* rather than after the transcript
  // exists: `extractAudio` trims during the download, and letting it cut first
  // would either stack two trims or leave planTalkTrim measuring offsets
  // against audio that had already been shifted underneath it.
  //
  // Why replace rather than run both: silence detection can only find a gap,
  // and the padding this is aimed at is *speech* — a greeting or a request to
  // subscribe, with no silence in front of it to find, sometimes over
  // background music. Measured in lib/talk-trim.ts on a recording with 47s of
  // talk in front and 27s behind, which the silence scan cannot see at all.
  //
  // Falls back to the silence trim when whisper isn't on this machine (the
  // deployed instance can't run it) — checked rather than assumed, because a
  // failed transcript here would otherwise mean no trim at all where there
  // used to be one.
  const talkTrimPossible =
    body.trimSilence &&
    !body.splitOnImport &&
    !excluding &&
    (await whisperAvailable());

  const extracted = await extractAudio(sourceUrl, {
    trimSilence: body.splitOnImport
      ? false
      : excluding
        ? false
        : talkTrimPossible
          ? false
          : body.trimSilence,
  });
  let { mp3, durationSeconds } = extracted;
  const { raw, original } = extracted;
  // Mutable: this starts as the plain silence trim's own account of itself,
  // then gets overwritten below if the talk trim runs instead — whichever one
  // actually touched the audio is the one worth reporting, and the two are
  // mutually exclusive by construction (see talkTrimPossible above).
  let trim = extracted.trim;

  // Checked on the untouched download, before a cover is fetched or a byte is
  // stored. Same gate as the upload route and for the same reason: a link is
  // just as capable of pointing at a MrBeast video as a file picker is, and
  // the passage matchers downstream will happily name a surah for one.
  const recitation = await withAudioFile(mp3, (audioPath) =>
    verifyRecitation(audioPath, durationSeconds),
  );
  // "Couldn't check" carries its own reason, which is the whole message the
  // person gets — a refusal that says to go and read a server log is no use
  // from a phone, and the log is gone by the time anyone asks.
  if (isUnchecked(recitation)) {
    throw new ImportRejectedError(
      `Imports can't be checked right now, so nothing was added. ${recitation.message}`,
      503,
    );
  }
  if (!recitation.ok) {
    throw new ImportRejectedError(rejectionMessage(recitation), 422);
  }

  // Safe to create now: everything that could still turn this import away has
  // had its say. Validated far above, so a missing one here is impossible
  // rather than something the user can act on.
  const reciter = await resolveReciter(body.reciterId, body.reciterName, body.reciterHonorific);
  if (!reciter) {
    throw new ImportRejectedError("Pick an existing reciter or enter a new name.", 400);
  }
  rollback.reciter(reciter);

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
      /*
       * Re-encoded before it is stored. A YouTube thumbnail arrives at
       * 1280x720 and around 130KB, and every place this app draws a cover is a
       * square `object-cover` box — so the width is cropped away unseen, and
       * what is left is a photograph compressed far past what a phone screen
       * can show. Home opens with two of these, and they were the largest
       * thing on the page.
       *
       * `shrinkImage` returns null when the result is no smaller, which is the
       * answer for a thumbnail that was already reasonable, and also when
       * ffmpeg could not read it at all — so the original is the fallback in
       * both cases rather than losing a cover to a re-encode.
       */
      const shrunk = await shrinkImage(thumb.buffer, thumb.contentType, COVER_SHORT_EDGE);
      const image = shrunk ?? {
        buffer: thumb.buffer,
        contentType: thumb.contentType,
        ext: thumb.contentType.includes("png") ? "png" : "jpg",
      };
      coverUrl = await rollback.put(
        `covers/${randomUUID()}.${image.ext}`,
        image.buffer,
        image.contentType,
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
  // Transcribed once, here, and handed to everything that needs it.
  //
  // Three things downstream read the recitation — the splitter, the ayah range
  // and the review decision — and until now the first two each transcribed the
  // recording separately, to different standards. Doing it once is not only
  // cheaper: the range is read from a transcript covering the whole recording
  // rather than its first five minutes, which is the difference between a range
  // and no range on anything longer (see detectFromTranscript).
  //
  // From `raw` rather than `mp3` for the reason splitRecording gives: one lossy
  // generation from the source instead of two, which measurably costs accuracy
  // on this hard an ASR task. Null when whisper isn't on this machine — the
  // deployed instance can't run it — in which case every consumer below falls
  // back to what it did before.
  // Skipped outright when the form turned analysis off — see `analyzeAudio`.
  // Null lands on the same path a whisper-less server already takes, so every
  // consumer below falls back rather than guessing.
  const transcript = body.analyzeAudio
    ? await withTempAudio(raw, (audioPath) => transcribeWithTimestamps(audioPath))
    : null;

  const split = body.splitOnImport
    ? await splitRecording(raw, mp3, durationSeconds, {
        combine: body.combineContinuations,
        transcript,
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

    return {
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
    };
  }

  // The talk trim, in place of the silence one that was skipped above. Applied
  // here because it needs the transcript, and before the audio is stored so
  // what gets uploaded is what gets played.
  //
  // Head and tail only, and `planTalkTrim` declines on a multi-surah recording
  // rather than guessing — see the guards there, which are the safety argument.
  // Recorded through `cutRanges` like the Fatihah exclusion, so it lands in the
  // edit map as an ordinary edit the editor can widen or undo.
  //
  // The sections are derived once, here, and reused by `needsReview` below:
  // both ask the same question of the same transcript, and the trim must see
  // them before it changes `durationSeconds` underneath them.
  //
  // `sectionsDuration` is pinned alongside them because the trim below changes
  // `durationSeconds`, while section offsets stay on the timeline they were
  // measured against — the untouched download. Handing the post-cut duration to
  // a section measured before the cut is how a final open-ended section gets
  // read as ending early.
  const sections = transcript
    ? reattributeInterludes(
        transcript,
        findSections(transcript, { minSectionSeconds: SECTION_FLOOR_SECONDS }),
        durationSeconds,
      )
    : null;
  const sectionsDuration = durationSeconds;

  let talkTrim: TalkTrim | null = null;
  let fatihahCuts: { startSeconds: number; endSeconds: number }[] = [];
  // What the CTC model measured, kept for the range below, and what was cut.
  let measuredWords: GuardWord[] | null = null;
  let removedRanges: { startSeconds: number; endSeconds: number }[] = [];
  if (talkTrimPossible && transcript && sections) {
    talkTrim = planTalkTrim({ segments: transcript, sections, durationSeconds });
    const measured = await measuredFatihahCuts(
      raw,
      transcript,
      durationSeconds,
      body.surahNumber,
      talkTrim.excludeRanges,
      talkTrim.surahNumber,
    );
    fatihahCuts = measured.cuts;
    measuredWords = measured.words;
    const planned = mergeRanges([...measured.talkCuts, ...fatihahCuts]);
    removedRanges = planned;
    if (planned.length > 0) {
      // `durationSeconds` is rounded (see extractAudio), so a tail cut planned
      // against it stops short of the real end and leaves a fraction of a
      // second of talk behind — measured at 0.38s on the test fixture, which is
      // audible at the very end of a track. Run any range that reaches the
      // rounded end past it instead; `cutRanges` clamps to the file's own
      // probed duration, so overshooting is exact where rounding is not.
      const ranges = planned.map((r) =>
        r.endSeconds >= durationSeconds ? { ...r, endSeconds: durationSeconds + 1 } : r,
      );
      const cut = await cutRanges(mp3, ranges);
      if (cut) {
        excludedOriginal = mp3;
        mp3 = cut.mp3;
        durationSeconds = cut.durationSeconds;
        excludeMap = cut.editMap;
        // Same "how much came off the front" the manual editor reports
        // (app/api/tracks/[id]/edit/route.ts) — read off the render rather
        // than off talkTrim.excludeRanges directly, since a tail-only cut
        // must still report 0 here rather than the tail's own start time.
        trim = {
          applied: true,
          offsetSeconds: keepRanges(cut.editMap, cut.durationSeconds)[0]?.start ?? 0,
          reason: null,
        };
      }
    }
    logTalkTrim(sourceUrl, talkTrim);
    // What the plan became once measured (lib/talk-trim-guard.ts): the plan
    // above is whisper's, and is not what was cut.
    if (talkTrim.excludeRanges.length > 0) {
      console.log(
        `[talk-trim] measured: ${measured.talkCuts.length ? measured.talkCuts.map((r) => `cut ${r.startSeconds.toFixed(1)}-${r.endSeconds.toFixed(1)}s`).join(", ") : "nothing cut"}`,
      );
    }
    if (fatihahCuts.length > 0) {
      console.log(
        `[cleanup] ${sourceUrl}\n    removed ${fatihahCuts.length} Al-Fatihah: ` +
          fatihahCuts.map((r) => `${r.startSeconds.toFixed(1)}-${r.endSeconds.toFixed(1)}s`).join(", "),
      );
    }
  }

  // Measured against what will actually be played: after any trim, so
  // leading silence can't drag the average down and over-boost the track.
  // The label is only for the log line; an untitled queued import is named by
  // the link it came from rather than by the placeholder chosen further down.
  const loudness = await measureAndLogLoudness(mp3, body.title ?? sourceUrl);

  // One track, so the whole recording is what gets stored.
  const audioUrl = await rollback.put(`audio/${randomUUID()}.mp3`, mp3, "audio/mpeg");

  // The untouched download is kept only when we actually cut something, so
  // the trim can be undone later without re-downloading. A Fatihah cut counts
  // as cutting something, and its source is the download before the cut.
  const keepAsOriginal = excludedOriginal ?? original;
  const originalAudioUrl = keepAsOriginal
    ? await rollback.put(`audio/${randomUUID()}-original.mp3`, keepAsOriginal, "audio/mpeg")
    : null;

  // Detection only has to work when the form didn't already answer it. The
  // audio is written to a temp file because transcription needs a path, and
  // by this point the mp3 only exists in memory and in storage. Transcribed
  // from `raw` rather than `mp3` for the same reason splitRecording is: one
  // lossy generation from the source instead of two. Passage identity
  // doesn't need to line up with any offset into the stored `mp3`, so using
  // the untouched download here is safe even when `mp3` was trimmed or cut.
  // `audioPath` is withheld along with the transcript when analysis is off:
  // the chain treats it as a signal it may transcribe from, so passing it
  // would buy back the whole cost `analyzeAudio: false` just declined.
  const detection = await withTempAudio(raw, (audioPath) =>
    runDetectionChain({
      providedSurahNumber: body.surahNumber ?? null,
      providedAyahStart: ayahStart,
      providedAyahEnd: ayahEnd,
      providedMethod: body.surahSource,
      audioPath: body.analyzeAudio ? audioPath : null,
      sourceUrl,
      durationSeconds,
      allowOcr: body.analyzeAudio && body.allowOcr,
      transcript,
    }),
  );

  // What the audio says about itself, checked for the errors confidence can't
  // see. Only the structural half is applied here: the chain has already had
  // its own say on confidence, and `needsReview` below ORs the two rather than
  // letting this overrule a human who filled the form in.
  const review =
    transcript && sections
      ? needsReview({
          sections,
          durationSeconds: sectionsDuration,
          segments: transcript,
          // What the *audio* was identified as, asked of the transcript here
          // rather than taken from the chain: when the form arrives with the
          // surah and range already filled in, the chain has nothing to do and
          // reports no confidence — and those values are usually the ones the
          // form itself read off this same audio a moment earlier. Taking the
          // chain's silence for "nothing identified" sent a clip the form had
          // just labelled correctly straight to Needs tagging.
          detection: heardAs(transcript),
        })
      : { needsReview: false, reasons: [] };
  if (review.needsReview) {
    console.log(`needs review: ${sourceUrl}\n  ${review.reasons.join("\n  ")}`);
  }

  // Whose surah and range get stored. A surah somebody picked is theirs; one
  // *parsed* from a caption went through the chain, which hands it back
  // unchanged unless the audio said otherwise — a different surah
  // (`titleOverruled`) or a different range than the one ayah the caption
  // happened to quote. So for a parsed title the chain's answer is the answer,
  // blanks included: a blank range there means the whole surah was heard, and
  // falling back to the caption's range would put the quoted ayah back.
  const labelFromChain = body.surahSource === "title" && detection.surahNumber !== null;
  const finalSurah = labelFromChain
    ? detection.surahNumber
    : (body.surahNumber ?? detection.surahNumber);
  // A caption's "1-7" on a four-ayah surah is dropped, not clamped: it says
  // the caption meant something else. See `rangeThatFits`.
  const heardRange = rangeThatFits(
    finalSurah,
    labelFromChain ? detection.ayahStart : (ayahStart ?? detection.ayahStart),
    labelFromChain ? detection.ayahEnd : (ayahEnd ?? detection.ayahEnd),
  );
  // Widened to what the measured words heard, unless somebody typed it: an
  // opening whisper mangled is the commonest wrong range (lib/talk-trim-guard.ts).
  const typedRange = body.surahSource === "manual" && ayahStart !== null;
  const finalRange = typedRange
    ? heardRange
    : rangeFromMeasured(finalSurah, heardRange, measuredWords, removedRanges);
  if (finalRange.ayahStart !== heardRange.ayahStart || finalRange.ayahEnd !== heardRange.ayahEnd) {
    const show = (r: typeof heardRange) => (r.ayahStart ? `${r.ayahStart}-${r.ayahEnd}` : "whole");
    console.log(`[range] ${sourceUrl}\n    ${show(heardRange)} heard by whisper, ${show(finalRange)} by measured words`);
  }

  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      // Only ever missing for a queued import whose probe found no surah to
      // name it after (see QueuedImportBody), so the audio gets the last word
      // — the same order as every other field here. Needs-review catches the
      // placeholder: a track detection couldn't name is one to tag by hand.
      //
      // A caption that is only hashtags is not a title either — see
      // `captionIsATitle` — so there the surah names the track too, whichever
      // way the surah was arrived at.
      title:
        (captionIsATitle(body.title) ? body.title : null) ??
        (labelFromChain ? detection.surahName : (body.surahName ?? detection.surahName)) ??
        body.title ??
        "Untitled recitation",
      surahName: labelFromChain ? detection.surahName : (body.surahName ?? detection.surahName),
      surahNumber: finalSurah,
      ayahStart: finalRange.ayahStart,
      ayahEnd: finalRange.ayahEnd,
      detectionMethod: detection.method,
      detectionConfidence: detection.confidence,
      needsReview: detection.needsReview || review.needsReview,
      publishedAt,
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
              sourceDurationSeconds: durationSeconds + Math.round(trim.offsetSeconds),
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

  return {
    ok: true,
    track,
    tracks: [track],
    trim,
    detection,
    // Present but not applied when a split was asked for and declined, so the
    // form can say why rather than silently importing one track.
    split: split ? { applied: false, reason: split.reason } : null,
    cleanup:
      fatihahCuts.length > 0
        ? {
            fatihahs: fatihahCuts.length,
            seconds: fatihahCuts.reduce((n, r) => n + (r.endSeconds - r.startSeconds), 0),
          }
        : null,
  };
}

/** What a split piece becomes on the Track row. */
/** What the recording as a whole was identified as, from its transcript. */
function heardAs(transcript: TranscriptSegment[]) {
  const heard = detectFromTranscript(transcript);
  return heard
    ? {
        surahNumber: heard.surahNumber,
        surahName: surahName(heard.surahNumber),
        ayahStart: heard.ayahStart,
        ayahEnd: heard.ayahEnd,
        confidence: heard.confidence,
      }
    : null;
}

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
 * What the talk trim decided, so a wrong cut can be recognised in the log
 * rather than only in the audio.
 */
function logTalkTrim(url: string, plan: TalkTrim): void {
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

  console.log(`\n[talk-trim] ${url}\n${lines.join("\n")}\n`);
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
