/**
 * The fallback chain that decides a recitation's surah and ayah range.
 *
 *   title  -> audio (Whisper + corpus) -> OCR (captions + corpus)
 *
 * Cheapest and most reliable first. Nothing below the auto-apply threshold is
 * treated as final: it's stored as a guess and flagged for review instead.
 * A wrong ayah label on a Quran archive is worse than an absent one, and a
 * silently mislabelled recitation is unlikely to be noticed later.
 */
import { MAX_TRANSCRIBE_SECONDS, detectFromAudio } from "@/lib/detect-audio";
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
  // 1. Title parsing or manual entry. Both are taken as certain.
  if (input.providedSurahNumber) {
    return applied(
      input.providedSurahNumber,
      input.providedAyahStart ?? null,
      input.providedAyahEnd ?? null,
      input.providedMethod ?? "title",
      null,
      null,
    );
  }

  // 2. The audio itself — the only signal present on every import.
  if (input.audioPath) {
    const audio = await detectFromAudio(input.audioPath, input.durationSeconds);
    if (audio) {
      // A truncated read always goes to review, whatever it scored: the surah
      // was named from the opening minutes alone, and the rest of the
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

  // 3. Burned-in captions. Costs a second download, so it's last and bounded.
  const ocrEligible =
    input.allowOcr !== false &&
    Boolean(input.sourceUrl) &&
    (input.durationSeconds ?? 0) > 0 &&
    (input.durationSeconds ?? 0) <= MAX_OCR_DURATION_SECONDS;

  if (ocrEligible && input.sourceUrl) {
    const ocr = await detectFromCaptions(input.sourceUrl);
    if (ocr) {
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
