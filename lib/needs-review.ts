/**
 * Whether a detected track should be published or held for a human to look at.
 *
 * The obvious design — threshold the section confidence — does not work, and
 * the measurement is worth carrying because it is counter-intuitive. Over 34
 * sections from 7 real recordings, confidence *anti*-correlates with the errors
 * that matter:
 *
 *   conf 1.000  Al-Kafirun, 635s   — a 6-ayah surah of 31 words, over 10 minutes
 *   conf 1.000  Al-Fatihah, 370s   — six minutes of a surah that runs under two
 *   conf 0.900  Al-Fatihah, 374s   — likewise
 *   conf 0.633  Az-Zumar 53-73     — correct, and flagged by any bar over 0.65
 *
 * The reason is structural rather than a tuning miss. `confidence` comes from
 * `detectAyahRange`, which scores **how completely a matched ayah was quoted**,
 * not whether the section's extent is right. A section whose first minute is a
 * real Al-Fatihah and whose remaining five are Az-Zumar still quotes Al-Fatihah
 * perfectly, so it scores 1.000. This is the same trap the recitation gate hit
 * for the same reason (see MIN_RECITATION_COVERAGE) — a score over *matched*
 * text cannot see the text it failed to match.
 *
 * So confidence is kept as one signal and paired with a structural one: does
 * the section last a plausible length for the ayat it claims to contain? That
 * question is answerable from the vendored corpus alone, and it catches exactly
 * what confidence misses.
 */
import { loadBySurah } from "@/lib/quran-corpus";
import type { SurahSection } from "@/lib/detect-boundaries";
import { MIN_SECTION_CONFIDENCE } from "@/lib/detect-boundaries";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { findRecitationRuns } from "@/lib/talk-trim";
import { FATIHAH_SURAH_NUMBER, MAX_FATIHAH_SECONDS } from "@/lib/surahs";

/**
 * Seconds per corpus word past which a section is not a plausible recitation.
 *
 * Measured over the same 34 sections, as section length divided by the word
 * count of the ayah range it claims. The sections that look right run 0.72 to
 * 3.80 s/word — the top of that being slow Taraweeh mujawwad, which is the
 * slowest recitation this library holds. Everything at 4.20 and above is
 * demonstrably wrong:
 *
 *   4.20  Al-Fatihah 126s     over MAX_FATIHAH_SECONDS
 *   4.50  Hud 39-39 45s       the shared-narrative mislabel
 *   5.17  Al-Fatihah 155s     over MAX_FATIHAH_SECONDS
 *   6.55  Al-Baqarah 37-37    72s for a single ayah
 *  12.33  Al-Fatihah 370s     over MAX_FATIHAH_SECONDS
 *  12.47  Al-Fatihah 374s     over MAX_FATIHAH_SECONDS
 *  15.00  Al-A'raf 111-112    3 minutes for two ayat
 *  20.47  Al-Kafirun 635s     10 minutes for a 31-word surah
 *
 * 4.0 sits in the empty band between the two groups. **n is 34, so treat this
 * as a working bound rather than a settled one** — widen it before narrowing
 * it, since the cost of a false flag is one tap and the cost of a false pass is
 * a wrong label in the library.
 *
 * A high pace means either the label is wrong or the ayah range under-reports
 * what was recited. Both are reasons to look, so the check does not need to
 * tell them apart.
 */
export const MAX_SECONDS_PER_WORD = 4.0;

/**
 * Words the corpus holds for `surah` between `ayahStart` and `ayahEnd`.
 *
 * Both null means the whole surah, which is how a complete recitation is
 * recorded everywhere else in the app.
 */
function corpusWords(
  surah: number,
  ayahStart: number | null,
  ayahEnd: number | null,
): number {
  const ayat = loadBySurah().get(surah);
  if (!ayat) return 0;

  const lo = ayahStart ?? 1;
  const hi = ayahEnd ?? ayat.length;

  let words = 0;
  for (const ayah of ayat) {
    if (ayah.ayah >= lo && ayah.ayah <= hi) words += ayah.words.length;
  }
  return words;
}

export type ReviewVerdict = {
  needsReview: boolean;
  /** Every reason found, in the order checked. Empty when nothing is wrong. */
  reasons: string[];
};

/** Why this one section can't be trusted, if it can't. */
export function reviewSection(
  section: SurahSection,
  durationSeconds: number,
): string[] {
  const reasons: string[] = [];
  const seconds = (section.endSeconds ?? durationSeconds) - section.startSeconds;

  if (section.surahNumber <= 0) {
    reasons.push("the recitation wasn't identified");
    return reasons;
  }

  if (section.confidence < MIN_SECTION_CONFIDENCE) {
    reasons.push(
      `${section.surahName} matched at ${section.confidence.toFixed(2)}, under ${MIN_SECTION_CONFIDENCE}`,
    );
  }

  // Al-Fatihah gets an absolute bound as well as the pace one, because its
  // length is known rather than estimated and it is the section this codebase
  // has repeatedly measured being over-extended.
  if (section.surahNumber === FATIHAH_SURAH_NUMBER && seconds > MAX_FATIHAH_SECONDS) {
    reasons.push(
      `Al-Fatihah can't run ${Math.round(seconds)}s — it was cut past where it ended`,
    );
    return reasons;
  }

  const words = corpusWords(section.surahNumber, section.ayahStart, section.ayahEnd);
  if (words > 0 && seconds / words > MAX_SECONDS_PER_WORD) {
    reasons.push(
      `${Math.round(seconds)}s is too long for ${section.surahName} ${section.ayahStart ?? 1}-${section.ayahEnd ?? "end"} (${words} words)`,
    );
  }

  return reasons;
}

/**
 * Whether the whole detection should be held back from publishing.
 *
 * One bad section holds the track: the sections tile the recording, so a
 * stretch that isn't what it says it is means some of this audio is filed
 * wrongly regardless of how well the rest scored.
 *
 * **Al-Fatihah sections are not consulted**, and that exclusion is what keeps
 * this from flagging nearly everything. `findSections` routinely runs a
 * Fatihah section past where the Fatihah ended — measured at 125s, 140s, 155s
 * and 370s against a 100s bound, on four of the eight recordings tested — but
 * Al-Fatihah is never what a track is filed *as*. It opens a rakah; the surah
 * that follows is the subject. So an over-long Fatihah is a statement about
 * where a seam landed, not about whether the track's label is right, and
 * holding publication on it asks a human to confirm a label the finding says
 * nothing about. `groupContinuations` and `dominantSurah` already drop
 * Al-Fatihah for the same reason.
 *
 * It still matters for cleanup, where the seam *is* the answer — call
 * `reviewSection` directly for that. This function answers the narrower
 * question of whether the label can be published unattended.
 */
export function needsReview({
  sections: found,
  durationSeconds,
  segments,
  detection,
}: {
  sections: SurahSection[];
  durationSeconds: number;
  /**
   * What detection made of the recording as a whole, for a recording too
   * short to have sections.
   *
   * `findSections` reads in windows of several lines and needs a run of them
   * to agree, so a clip of one or two lines — which is every TikTok and most
   * reels — comes back with no sections at all. Before Nov 2026 that was read
   * as "nothing in the recording was identified" and held the track, however
   * well it had been identified: of nine real TikTok clips detected from the
   * audio, eight went to Needs tagging on this line alone, two of them at
   * confidence 1.000. A clip with no seams in it is one section, and the
   * detection is that section's label.
   *
   * Only when the audio spoke for it — a null confidence is a surah taken from
   * a title with nothing heard to support it, and that is still nothing
   * identified.
   */
  detection?: {
    surahNumber: number | null;
    surahName: string | null;
    ayahStart: number | null;
    ayahEnd: number | null;
    confidence: number | null;
  } | null;
  /**
   * The transcript, when the caller has it, so the last section can be
   * measured against where the recitation stopped rather than where the file
   * did.
   *
   * Without this the pace check reads the tail of a prayer — rukuh, sujood,
   * the salam — as part of the final section and calls a correct label
   * implausible: "371s is too long for As-Saffat 172-182" on a recording whose
   * recitation ended four minutes before the file did. The same open-ended-end
   * problem `planSurahOnly` has, and the same fix.
   */
  segments?: TranscriptSegment[] | null;
}): ReviewVerdict {
  const sections =
    found.length === 0 && detection?.surahNumber && detection.confidence !== null
      ? [
          {
            surahNumber: detection.surahNumber,
            surahName: detection.surahName ?? "",
            startSeconds: 0,
            endSeconds: null,
            ayahStart: detection.ayahStart,
            ayahEnd: detection.ayahEnd,
            confidence: detection.confidence,
          },
        ]
      : found;

  if (sections.length === 0) {
    return { needsReview: true, reasons: ["nothing in the recording was identified"] };
  }

  const subject = sections.filter((s) => s.surahNumber !== FATIHAH_SURAH_NUMBER);
  // Unless Al-Fatihah is the whole recording, in which case it is the subject.
  const considered = subject.length > 0 ? subject : sections;

  const reasons = considered.flatMap((section) => {
    if (section.endSeconds !== null || !segments) {
      return reviewSection(section, durationSeconds);
    }
    // Open-ended, so its end is the file's, not the recitation's.
    const runs = findRecitationRuns(segments, section.surahNumber);
    const endsAt = runs.length > 0 ? runs[runs.length - 1].endSeconds : durationSeconds;
    return reviewSection(section, Math.max(section.startSeconds, endsAt));
  });

  return { needsReview: reasons.length > 0, reasons };
}
