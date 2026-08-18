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
 */
export function needsReview({
  sections,
  durationSeconds,
}: {
  sections: SurahSection[];
  durationSeconds: number;
}): ReviewVerdict {
  if (sections.length === 0) {
    return { needsReview: true, reasons: ["nothing in the recording was identified"] };
  }

  const reasons = sections.flatMap((s) => reviewSection(s, durationSeconds));
  return { needsReview: reasons.length > 0, reasons };
}
