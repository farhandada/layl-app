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
 * Detections at or above this are applied without asking.
 *
 * The measured gap is wide — a correct passage scores ~0.84–0.96 while an
 * unrelated one lands near 0.36 — so 0.80 sits inside the empty band with
 * margin on both sides rather than splitting the difference.
 */
export const AUTO_APPLY_CONFIDENCE = 0.8;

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
): ChainOutcome {
  const belowThreshold =
    confidence !== null && confidence < AUTO_APPLY_CONFIDENCE;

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
  ): ChainOutcome | null {
    if (providedSurah === null) return null;
    if (detection.surahNumber !== providedSurah) return null;
    if (detection.ayahStart === null) return null;

    const belowThreshold = detection.confidence < AUTO_APPLY_CONFIDENCE;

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

  // 1. Title parsing or manual entry. Both are taken as certain — but only a
  // complete answer stops here. A surah without a range leaves work to do.
  if (providedSurah && providedStart !== null) {
    return applied(
      providedSurah,
      providedStart,
      providedEnd,
      providedMethod,
      null,
      null,
    );
  }

  // 2. The audio itself — the only signal present on every import.
  if (input.audioPath || input.transcript) {
    // A transcript the caller already has covers the whole recording, so it
    // answers the range too; transcribing here would stop at the cap and have
    // to withhold it.
    const audio = input.transcript
      ? detectFromTranscript(input.transcript)
      : await detectFromAudio(input.audioPath!, input.durationSeconds);
    if (audio) {
      if (providedSurah) {
        // A truncated read has a null range already, so it falls through here
        // exactly as it should: nothing was learned about the ayat.
        const range = rangeFor(audio, "the recitation audio");
        if (range) return range;
      } else {
        // A truncated read always goes to review, whatever it scored: the
        // surah was named from the opening minutes alone, and the rest of the
        // recording could be anything. Confidence measures how well the
        // transcript matched, not how much of the recording the transcript was.
        const note = audio.truncated
          ? `Surah identified from the first ${Math.round(MAX_TRANSCRIBE_SECONDS / 60)} minutes ` +
            `(confidence ${audio.confidence}); ayah range left open, since the rest wasn't heard.`
          : audio.confidence >= AUTO_APPLY_CONFIDENCE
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
        const range = rangeFor(ocr, "on-screen captions");
        if (range) return range;
      } else {
        const note =
          ocr.confidence >= AUTO_APPLY_CONFIDENCE
            ? `Detected from on-screen captions (confidence ${ocr.confidence}).`
            : `Best guess from on-screen captions (confidence ${ocr.confidence}) — flagged for review.`;
        return applied(
          ocr.surahNumber,
          ocr.ayahStart,
          ocr.ayahEnd,
          "ocr",
          ocr.confidence,
          note,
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
    return applied(providedSurah, null, null, providedMethod, null, null);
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
