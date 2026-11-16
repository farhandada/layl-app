/**
 * The fallback chain that decides a recitation's surah and ayah range.
 *
 *   title  -> audio (Whisper + corpus) -> OCR (captions + corpus)
 *
 * Cheapest and most reliable first. Nothing below the auto-apply threshold is
 * treated as final: it's stored as a guess and flagged for review instead.
 * A wrong ayah label on a Quran archive is worse than an absent one, and a
 * silently mislabelled recitation is unlikely to be noticed later.
 *
 * The surah and the range are two questions, not one. A caption reading
 * "🎞️ Surah Qalam / 🎙️ Qari Youssef Gebril" answers the first and says nothing
 * about the second, which is the ordinary shape of an Instagram caption rather
 * than an edge case. So a known surah stops the surah being *detected* — it is
 * already known — but the stages below still run for the range alone.
 */
import {
  MAX_TRANSCRIBE_SECONDS,
  detectFromAudio,
  detectFromTranscript,
  type TranscriptSegment,
} from "@/lib/detect-audio";
import { MAX_OCR_DURATION_SECONDS, detectFromCaptions } from "@/lib/detect-ocr";
import { surahName } from "@/lib/surahs";

/**
 * Detections read from the audio at or above this are applied without asking.
 *
 * 0.65 since Nov 2026, when `detectAyahRange` stopped scoring each ayah on its
 * own (see the top of `lib/detect-ayah.ts`). It was 0.80, and that number
 * belonged to the old score: the two measure different things, so the bar had
 * to be measured again rather than carried over.
 *
 * Swept over 81 clips of known surah and range, clean and phone-quality, as
 * this model transcribes them (`pnpm test:detect-clips`):
 *
 *            clean                 phone-quality
 *   bar   applied  wrong        applied  wrong
 *   0.55     81      1             80      1
 *   0.65     79      1             78      1
 *   0.75     77      1             67      1
 *   0.80     72      1             56      1
 *
 * The wrong column does not move, and that is the finding. The one wrong
 * answer is a range an ayah or two out at one end, scored 0.938 — nothing a
 * bar can catch — while everything a higher bar holds back is *correct*: at
 * 0.80, 25 of 81 phone-quality clips went to Needs tagging with the right
 * answer already on them. Across four other models' transcripts of the same
 * clips the pattern is the same: wrong answers sit anywhere from 0.54 to
 * 0.99.
 *
 * What the score does catch sits below 0.65. Text that fits two places is
 * capped at 0.6 by the matcher itself, and a passage is not reported at all
 * under 0.5.
 *
 * The honest limit of this: not one of 480 detections named the wrong surah,
 * so nothing here says where a wrong surah would score. The recitation gate
 * and the plausibility checks in `needsReview` are what stand in front of
 * that, not this number.
 */
export const AUTO_APPLY_CONFIDENCE = 0.65;

/**
 * The same decision for on-screen captions, which are scored by
 * `detectAyahRangeUnordered` — the per-ayah matcher, and the score this bar
 * was first measured on. There a correct passage scores ~0.84-0.96 while an
 * unrelated one lands near 0.36, so 0.80 sits inside the empty band with
 * margin on both sides.
 */
export const CAPTION_APPLY_CONFIDENCE = 0.8;

/**
 * The same decision, for a detection read off a whole-file transcript.
 *
 * 0.80 was measured over transcripts capped at MAX_TRANSCRIBE_SECONDS, and it
 * does not carry across: confidence scores how completely each matched ayah was
 * quoted, so a longer transcript folds in more of the stretches whisper mangled
 * and lands systematically lower for the *same* correct answer. Measured over
 * eight local recordings, every one of them correct: 0.622, 0.672, 0.710,
 * 0.710, 0.710, 0.813, 0.949, 0.950. At 0.80 five of the eight would be held.
 *
 * 0.65 clears all but the lowest of those, and that one (0.622) is held anyway
 * by the plausibility check, so the bar costs nothing there — but it is a
 * near-miss rather than clearance, and the next recording like it will turn on
 * this number.
 *
 * It is a floor, not a discriminator, and it deliberately does less work than
 * the bar above it: the plausibility checks in `needsReview` are what catch a
 * wrong answer here, which is just as well since confidence rated the
 * Al-Kafirun error 1.000. Re-measured over the five recordings still on disk,
 * confidence alone held three of five at 0.80 and none at 0.65, while
 * plausibility held two — naming what was wrong each time (Sad 74-74 and
 * Al-Hijr 50-50 on one recording, Al-A'raf 111-112 on another — the
 * shared-narrative trap). A third recording's Al-Baqarah range looked
 * implausible for the same reason `findSections`' merge step used to report
 * it wrong: measuring a merged section's range from only its first slice of
 * transcript reported 1-9 for a passage that ran to 24. Fixed at the source
 * rather than here — see step 4 of `findSections` in
 * `lib/detect-boundaries.ts` — so this bar didn't have to launder it. Held for
 * a stated reason beats held for a low number.
 *
 * Thin evidence, and worth saying so: eight recordings, all positives, no
 * full-transcript negative to place the other side of the band. Revisit when
 * one turns up.
 */
export const FULL_TRANSCRIPT_CONFIDENCE = 0.65;

export type DetectionMethod = "title" | "audio" | "ocr" | "manual";

export type ChainOutcome = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  method: DetectionMethod | null;
  confidence: number | null;
  needsReview: boolean;
  /** Short human-readable note about what happened, for the import response. */
  note: string | null;
};

export type ChainInput = {
  /** Surah already decided from the title, or typed in by hand. */
  providedSurahNumber?: number | null;
  providedAyahStart?: number | null;
  providedAyahEnd?: number | null;
  /** Whether the provided value came from parsing or from the user. */
  providedMethod?: "title" | "manual";
  /** Local path to the downloaded audio, for transcription. */
  audioPath?: string | null;
  /** Source URL, for the OCR fallback's video download. */
  sourceUrl?: string | null;
  durationSeconds?: number;
  /** Set false to skip the extra video download entirely. */
  allowOcr?: boolean;
  /**
   * A whole-file transcript of `audioPath`, when the caller already has one.
   *
   * Preferred over transcribing again, and not merely as an economy: the
   * transcript this function would produce on its own stops at
   * MAX_TRANSCRIBE_SECONDS, which is why the ayah range is withheld on
   * anything longer. A transcript that covers the recording can answer the
   * range as well as the surah. See detectFromTranscript.
   */
  transcript?: TranscriptSegment[] | null;
};

function applied(
  surahNumber: number,
  ayahStart: number | null,
  ayahEnd: number | null,
  method: DetectionMethod,
  confidence: number | null,
  note: string | null,
  /**
   * Send it to review regardless of score. Used when the evidence was partial
   * rather than weak — a high confidence over the opening five minutes says
   * nothing about the hour that followed, so the score can't speak for it.
   */
  forceReview = false,
  /** Which bar this score should be read against. See FULL_TRANSCRIPT_CONFIDENCE. */
  bar = AUTO_APPLY_CONFIDENCE,
): ChainOutcome {
  const belowThreshold = confidence !== null && confidence < bar;

  return {
    surahNumber,
    surahName: surahName(surahNumber),
    ayahStart,
    ayahEnd,
    method,
    confidence,
    needsReview: belowThreshold || forceReview,
    note,
  };
}

export async function runDetectionChain(input: ChainInput): Promise<ChainOutcome> {
  const providedSurah = input.providedSurahNumber ?? null;
  const providedStart = input.providedAyahStart ?? null;
  const providedEnd = input.providedAyahEnd ?? null;
  const providedMethod = input.providedMethod ?? "title";

  /**
   * Narrows a detection down to the ayah range, for an import whose surah is
   * already settled. Null when the detection can't speak for the range.
   *
   * The provided surah stands whatever the detector thought — a title or a
   * typed-in answer outranks a transcript — so a detection naming a *different*
   * surah is discarded entirely rather than having its range pinned onto a
   * surah it wasn't describing.
   *
   * Agreeing on the surah is the check that matters here, and it is a real one:
   * the detector reached 68 from the audio alone, out of 114 it could have
   * reached. What confidence adds on top is weaker than it looks, because it
   * measures how *completely each matched ayah was quoted*, not how sure we are
   * of the passage — so a range that grows to include genuinely-recited ayat
   * whisper half-swallowed scores lower than a shorter wrong one. Measured on
   * the Al-Qalam reel: the correct 34–43 scores 0.796, the truncated 34–39
   * scores 0.820. Rejecting below the bar would keep the worse answer and
   * discard the better.
   *
   * So a low score doesn't discard the range, it flags it — the same bargain
   * `applied` makes everywhere else in this chain. `detectAyahRange` already
   * refuses anything under 0.5, so that is the real floor.
   */
  function rangeFor(
    detection: {
      surahNumber: number;
      ayahStart: number | null;
      ayahEnd: number | null;
      confidence: number;
    },
    from: string,
    bar = AUTO_APPLY_CONFIDENCE,
  ): ChainOutcome | null {
    if (providedSurah === null) return null;
    if (detection.surahNumber !== providedSurah) return null;
    if (detection.ayahStart === null) return null;

    const belowThreshold = detection.confidence < bar;

    return {
      surahNumber: providedSurah,
      surahName: surahName(providedSurah),
      ayahStart: detection.ayahStart,
      ayahEnd: detection.ayahEnd,
      // The surah still came from where it came from; only the range is new.
      method: providedMethod,
      confidence: detection.confidence,
      needsReview: belowThreshold,
      note: belowThreshold
        ? `Ayah range read from ${from} (confidence ${detection.confidence}) — flagged for review.`
        : `Ayah range read from ${from} (confidence ${detection.confidence}).`,
    };
  }

  /**
   * What to do when a title names one surah and the recitation is another.
   *
   * A typed-in surah always stands: a person chose it. A *parsed* one is a
   * reading of free text, and free text is mostly not about the surah — on
   * real TikTok captions "Sheikh Abdul Rahman Al-Sudais" parsed as Ar-Rahman
   * over audio that was Aal-E-Imran 75-80 at 0.683, and before Nov 2026 that
   * detection was discarded and the caption's guess published without review.
   *
   * So the audio outranks a parsed title when it clears the bar and heard the
   * whole recording: across 480 detections over 81 clips of known surah, not
   * one at or over the bar named the wrong surah, which is a better record
   * than a caption has. When it disagrees but is under the bar, or only heard
   * the opening, neither is trusted over the other — the title's surah stays
   * and a person is asked, with both named.
   */
  function titleOverruled(
    audio: {
      surahNumber: number;
      ayahStart: number | null;
      ayahEnd: number | null;
      confidence: number;
      truncated: boolean;
    },
    bar: number,
  ): ChainOutcome | null {
    if (providedSurah === null || providedMethod !== "title") return null;
    if (audio.surahNumber === providedSurah) return null;

    const titled = surahName(providedSurah) ?? `surah ${providedSurah}`;
    const heard = surahName(audio.surahNumber) ?? `surah ${audio.surahNumber}`;

    if (audio.confidence >= bar && !audio.truncated) {
      return applied(
        audio.surahNumber,
        audio.ayahStart,
        audio.ayahEnd,
        "audio",
        audio.confidence,
        `The title reads as ${titled}, but the recitation is ${heard} ` +
          `(confidence ${audio.confidence}) — labelled from the audio.`,
        false,
        bar,
      );
    }

    return applied(
      providedSurah,
      providedStart,
      providedEnd,
      "title",
      audio.confidence,
      `The title reads as ${titled}, but the recitation sounded like ${heard} ` +
        `(confidence ${audio.confidence}) — flagged for review.`,
      true,
    );
  }

  // 1. Title parsing or manual entry. Both are taken as certain — but only a
  // complete answer stops here. A surah without a range leaves work to do.
  //
  // "Complete" stops here only for an answer a person typed, or when there is
  // no audio to ask. A range *parsed* from a caption is the weakest thing in
  // this file: a caption quotes the one ayah it is about and the clip recites
  // the whole surah. A real reel captioned with the translation of Ad-Duha 3
  // was filed as "Ad-Duha (3)" over a recitation of all eleven ayat, without
  // review, because a title that named a range was never checked against
  // anything. Where the recording can be listened to, it is — see step 2.
  const canListen = Boolean(input.audioPath || input.transcript);
  if (
    providedSurah &&
    providedStart !== null &&
    (providedMethod === "manual" || !canListen)
  ) {
    return applied(
      providedSurah,
      providedStart,
      providedEnd,
      providedMethod,
      null,
      null,
    );
  }

  // Whether the recording was listened to, and whether any of it was placed —
  // read at the very end, for a titled surah the audio never spoke for.
  const listened = Boolean(input.audioPath || input.transcript);
  let placedAnything = false;

  // 2. The audio itself — the only signal present on every import.
  if (input.audioPath || input.transcript) {
    // A transcript the caller already has covers the whole recording, so it
    // answers the range too; transcribing here would stop at the cap and have
    // to withhold it.
    const audio = input.transcript
      ? detectFromTranscript(input.transcript)
      : await detectFromAudio(input.audioPath!, input.durationSeconds);
    // Which bar the score is read against depends on where it came from, since
    // the two transcripts score differently for the same right answer.
    const bar = input.transcript
      ? FULL_TRANSCRIPT_CONFIDENCE
      : AUTO_APPLY_CONFIDENCE;
    if (audio) {
      placedAnything = true;
      if (providedSurah) {
        // The caption named a range as well as the surah, and the audio agrees
        // on the surah. Then the range is the audio's wherever it heard the
        // whole recording and clears the bar — a blank one included, which is
        // how a complete surah is written — and the caption's otherwise.
        if (providedStart !== null && audio.surahNumber === providedSurah) {
          const trusted = audio.confidence >= bar && !audio.truncated;
          const same = audio.ayahStart === providedStart && audio.ayahEnd === providedEnd;
          return {
            surahNumber: providedSurah,
            surahName: surahName(providedSurah),
            ayahStart: trusted ? audio.ayahStart : providedStart,
            ayahEnd: trusted ? audio.ayahEnd : providedEnd,
            method: providedMethod,
            confidence: audio.confidence,
            needsReview: false,
            note:
              trusted && !same
                ? `The title gives ayah ${providedStart}${
                    providedEnd && providedEnd !== providedStart ? `-${providedEnd}` : ""
                  }, but the recitation is ${
                    audio.ayahStart === null
                      ? "the whole surah"
                      : `ayah ${audio.ayahStart}${
                          audio.ayahEnd && audio.ayahEnd !== audio.ayahStart ? `-${audio.ayahEnd}` : ""
                        }`
                  } (confidence ${audio.confidence}) — range taken from the audio.`
                : null,
          };
        }

        // A truncated read has a null range already, so it falls through here
        // exactly as it should: nothing was learned about the ayat.
        const range = rangeFor(audio, "the recitation audio", bar);
        if (range) return range;

        const disagreement = titleOverruled(audio, bar);
        if (disagreement) return disagreement;
      } else {
        // A truncated read always goes to review, whatever it scored: the
        // surah was named from the opening minutes alone, and the rest of the
        // recording could be anything. Confidence measures how well the
        // transcript matched, not how much of the recording the transcript was.
        const note = audio.truncated
          ? `Surah identified from the first ${Math.round(MAX_TRANSCRIBE_SECONDS / 60)} minutes ` +
            `(confidence ${audio.confidence}); ayah range left open, since the rest wasn't heard.`
          : audio.confidence >= bar
            ? `Detected from the recitation audio (confidence ${audio.confidence}).`
            : `Best guess from the audio (confidence ${audio.confidence}) — flagged for review.`;
        return applied(
          audio.surahNumber,
          audio.ayahStart,
          audio.ayahEnd,
          "audio",
          audio.confidence,
          note,
          audio.truncated,
          bar,
        );
      }
    }
  }

  // 3. Burned-in captions. Costs a second download, so it's last and bounded.
  const ocrEligible =
    input.allowOcr !== false &&
    Boolean(input.sourceUrl) &&
    (input.durationSeconds ?? 0) > 0 &&
    (input.durationSeconds ?? 0) <= MAX_OCR_DURATION_SECONDS;

  if (ocrEligible && input.sourceUrl) {
    const ocr = await detectFromCaptions(input.sourceUrl);
    if (ocr) {
      if (providedSurah) {
        const range = rangeFor(ocr, "on-screen captions", CAPTION_APPLY_CONFIDENCE);
        if (range) return range;
      } else {
        const note =
          ocr.confidence >= CAPTION_APPLY_CONFIDENCE
            ? `Detected from on-screen captions (confidence ${ocr.confidence}).`
            : `Best guess from on-screen captions (confidence ${ocr.confidence}) — flagged for review.`;
        return applied(
          ocr.surahNumber,
          ocr.ayahStart,
          ocr.ayahEnd,
          "ocr",
          ocr.confidence,
          note,
          false,
          CAPTION_APPLY_CONFIDENCE,
        );
      }
    }
  }

  // The surah was known all along and only the range eluded us. That is not a
  // failure worth queueing: blank start and end already mean "the whole surah"
  // (see Track.ayahStart), which is both the honest answer and the likely one.
  // Sending these to Needs tagging would bury the entries that genuinely have
  // no surah under every caption that simply didn't state its ayat.
  if (providedSurah) {
    // Unless the audio was listened to and nothing in it could be placed
    // anywhere in the Qur'an. Then the surah is a caption's word against the
    // recording's silence on the matter, and that is the one case worth a
    // look: it is what an adhan filed as Surah Al-Fajr looked like ("Salatul
    // Fajr Athan in Masjid Nabawi"). Rare by construction — the matcher
    // placed every one of 81 real clips — so this adds little to the queue.
    const unheard =
      providedMethod === "title" && listened && !placedAnything;
    return applied(
      providedSurah,
      // Whatever range came with it stands: nothing was heard to replace it.
      providedStart,
      providedEnd,
      providedMethod,
      null,
      unheard
        ? `The title reads as ${surahName(providedSurah)}, but nothing in the audio could be matched to the Qur'an — flagged for review.`
        : null,
      unheard,
    );
  }

  // Nothing worked — leave it blank and queue it for manual tagging.
  return {
    surahNumber: null,
    surahName: null,
    ayahStart: null,
    ayahEnd: null,
    method: null,
    confidence: null,
    needsReview: true,
    note: "Couldn't work out the surah — added to Needs tagging.",
  };
}
