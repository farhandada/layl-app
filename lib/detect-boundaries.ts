/**
 * Finds where one surah gives way to the next inside a single recording.
 *
 * A Taraweeh upload commonly runs Fatihah -> surah -> surah without a break, and
 * the title rarely says where the seam is. This locates the seams from the audio
 * so the recording can be cut into a track per surah.
 *
 * Three passes, because no single one of them is reliable on its own:
 *
 *   1. Coarse — slide a window over the transcript and ask the corpus matcher
 *      which surah it is. Stable, but a window straddling a seam is decided by
 *      whichever surah fills more of it, which puts the answer out by up to half
 *      a window.
 *   2. Smooth — discard runs too short to be a real section. A recitation of a
 *      surah lasts minutes; a one-window blip is a coincidental match.
 *   3. Refine — inside a bracket around each coarse seam, pick the split that
 *      best separates "belongs to A" from "belongs to B".
 *
 * Everything runs locally against the vendored corpus. No API, no cost.
 */
import { arabicWords, wordsMatch } from "@/lib/arabic";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { detectAyahRange } from "@/lib/detect-ayah";
import { loadBySurah } from "@/lib/quran-corpus";
import { surahName } from "@/lib/surahs";

/**
 * Transcript lines per coarse window (~60s at whisper's usual line length).
 *
 * Long enough to contain a contiguous run of ayat, which is what the corpus
 * matcher scores on; much shorter and a single line of lossy Arabic decides it.
 */
const WINDOW = 5;

/** Windows a surah must hold to count as a section rather than a mismatch. */
const MIN_RUN_WINDOWS = 3;

/**
 * A section shorter than this is folded into the one after it.
 *
 * Aimed at the Fatihah recited before the surah in a Taraweeh recording: it's a
 * genuine surah change, but a 40-second track of it is clutter rather than
 * something to keep. Anything long enough to actually be a recitation survives.
 */
const MIN_SECTION_SECONDS = 60;

/** Below this, the section isn't trusted enough to cut on. */
export const MIN_SECTION_CONFIDENCE = 0.6;

export type SurahSection = {
  surahNumber: number;
  surahName: string;
  startSeconds: number;
  /** Null on the final section, which runs to the end of the recording. */
  endSeconds: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  /** 0–1, from the corpus matcher over this section's own text. */
  confidence: number;
};

/**
 * Fraction of a chunk's words sitting in a run of two or more shared with some
 * ayah of `surah`.
 *
 * Two, not three: the opening ayat of Adh-Dhariyat are two words long, and a
 * three-word floor scores the very line that marks the seam at zero. Coverage
 * rather than longest-run because this measures how much of the text the surah
 * explains, not whether one good quotation exists.
 */
export function surahCoverage(words: string[], surah: number): number {
  if (words.length === 0) return 0;

  const ayat = loadBySurah().get(surah);
  if (!ayat || ayat.length === 0) return 0;

  const covered = new Array<boolean>(words.length).fill(false);

  for (const ayah of ayat) {
    for (let t = 0; t < words.length; t++) {
      for (let i = 0; i < ayah.words.length; i++) {
        if (!wordsMatch(ayah.words[i], words[t])) continue;

        let run = 1;
        while (
          i + run < ayah.words.length &&
          t + run < words.length &&
          wordsMatch(ayah.words[i + run], words[t + run])
        ) {
          run++;
        }
        if (run >= 2) {
          for (let r = 0; r < run; r++) covered[t + r] = true;
        }
      }
    }
  }

  return covered.filter(Boolean).length / words.length;
}

/**
 * How much of an ayah has to survive transcription to count as recited.
 *
 * Tuned against four known sections: at 0.5 the ends were exact but the starts
 * ran 2–5 ayat high; at 0.25 and below the ends blew apart entirely (30 ayat of
 * Adh-Dhariyat came back as 46, and 22 of Al-Isra as 108) because chance matches
 * on common phrasing crept in. 0.35 put every end exactly right.
 *
 * A looser bar is affordable here than in detect-ayah.ts because the surah is
 * already known — a stray match can only stretch the range, not misname it.
 */
const AYAH_PRESENT_FRACTION = 0.35;

/**
 * Recitation starting this close to the top is taken as starting at ayah 1.
 *
 * The opening of a section is exactly where transcription is worst — the reciter
 * is coming out of a pause and the Bismillah runs into the first ayah — so the
 * measured start is reliably a little late. Beginning at ayah 2 or 3 is
 * vanishingly rare next to beginning at 1, so the near miss is the likelier
 * reading.
 */
const START_SNAP_AYAH = 3;

/**
 * Lowest and highest ayah of `surah` that actually appear in the text.
 *
 * detectAyahRange deliberately reports the longest *unbroken* run, which is the
 * right answer when identifying an unknown passage but the wrong one here: a
 * section is contiguous recitation by construction, so a few ayat the transcript
 * garbled shouldn't shorten the range. Reading complete Surah Qaf came back as
 * ayah 14–33 that way, instead of 1–45.
 *
 * Both null means "the whole surah", which is what a blank range means
 * everywhere else in the app.
 */
function ayahSpan(
  words: string[],
  surah: number,
): { ayahStart: number | null; ayahEnd: number | null } {
  const ayat = loadBySurah().get(surah);
  if (!ayat || words.length === 0) return { ayahStart: null, ayahEnd: null };

  let lowest: number | null = null;
  let highest: number | null = null;

  for (const ayah of ayat) {
    if (ayah.words.length === 0) continue;

    let best = 0;
    for (let t = 0; t < words.length; t++) {
      for (let i = 0; i < ayah.words.length; i++) {
        if (!wordsMatch(ayah.words[i], words[t])) continue;
        let run = 1;
        while (
          i + run < ayah.words.length &&
          t + run < words.length &&
          wordsMatch(ayah.words[i + run], words[t + run])
        ) {
          run++;
        }
        if (run > best) best = run;
      }
    }

    // Two words minimum so the two-word ayat that open Adh-Dhariyat can register
    // at all, plus the fraction bar so a long ayah needs more than a fragment.
    if (best < 2 || best / ayah.words.length < AYAH_PRESENT_FRACTION) continue;

    if (lowest === null || ayah.ayah < lowest) lowest = ayah.ayah;
    if (highest === null || ayah.ayah > highest) highest = ayah.ayah;
  }

  if (lowest === null || highest === null) {
    return { ayahStart: null, ayahEnd: null };
  }

  if (lowest <= START_SNAP_AYAH) lowest = 1;

  // Reciting a surah end to end is described by leaving the range blank, not by
  // spelling out 1 to its last ayah.
  if (lowest === 1 && highest >= ayat.length - 1) {
    return { ayahStart: null, ayahEnd: null };
  }

  return { ayahStart: lowest, ayahEnd: highest };
}

/**
 * The split point in `[lo, hi]` that best separates surah `a` from surah `b`.
 *
 * Scores every candidate on the whole bracket rather than classifying each line
 * on its own: transcription of melodic recitation is lossy enough that
 * individual lines score zero for both surahs, and letting one of those decide
 * the seam puts the cut in the wrong place.
 */
function findChangepoint(
  segments: TranscriptSegment[],
  lo: number,
  hi: number,
  a: number,
  b: number,
): number {
  const aScores: number[] = [];
  const bScores: number[] = [];

  for (let i = lo; i <= hi; i++) {
    const words = arabicWords(segments[i].text);
    aScores.push(surahCoverage(words, a));
    bScores.push(surahCoverage(words, b));
  }

  let bestIndex = 0;
  let bestScore = -Infinity;

  for (let k = 0; k <= aScores.length; k++) {
    let score = 0;
    for (let i = 0; i < k; i++) score += aScores[i] - bScores[i];
    for (let i = k; i < aScores.length; i++) score += bScores[i] - aScores[i];
    if (score > bestScore) {
      bestScore = score;
      bestIndex = k;
    }
  }

  return Math.min(lo + bestIndex, segments.length - 1);
}

/** Replaces runs shorter than `minRunWindows` with their surrounding surah. */
function smooth(
  coarse: (number | null)[],
  minRunWindows: number,
): (number | null)[] {
  const out = [...coarse];

  let i = 0;
  while (i < out.length) {
    let j = i;
    while (j < out.length && out[j] === out[i]) j++;
    if (j - i < minRunWindows) {
      for (let k = i; k < j; k++) out[k] = null;
    }
    i = j;
  }

  // Carry the nearest surviving verdict into the gaps, forwards then back, so
  // an unmatched stretch joins whichever section surrounds it.
  for (let k = 1; k < out.length; k++) if (out[k] === null) out[k] = out[k - 1];
  for (let k = out.length - 2; k >= 0; k--) if (out[k] === null) out[k] = out[k + 1];

  return out;
}

/**
 * Splits a timestamped transcript into one section per surah.
 *
 * Returns a single section when the recording never changes surah, and an empty
 * array when nothing matched the corpus at all.
 *
 * `minSectionSeconds` is what the two callers disagree about. Splitting wants
 * the default: a 40-second Fatihah before the surah is a real change but a
 * pointless *track*, so it's folded into what follows. Trimming wants it kept,
 * because that opening is precisely the thing being cut off — so it passes
 * something small.
 */
export function findSections(
  segments: TranscriptSegment[],
  {
    minSectionSeconds = MIN_SECTION_SECONDS,
    minRunWindows = MIN_RUN_WINDOWS,
  }: { minSectionSeconds?: number; minRunWindows?: number } = {},
): SurahSection[] {
  if (segments.length === 0) return [];

  // 1. Coarse: which surah does each window look like?
  const coarse = segments.map((_, i) => {
    const text = segments
      .slice(i, i + WINDOW)
      .map((s) => s.text)
      .join(" ");
    return detectAyahRange(text)?.surahNumber ?? null;
  });

  const smoothed = smooth(coarse, minRunWindows);
  if (smoothed.every((s) => s === null)) return [];

  // 2. Every place the verdict changes, with the boundary refined.
  const cutIndices: number[] = [];
  for (let i = 1; i < smoothed.length; i++) {
    const before = smoothed[i - 1];
    const after = smoothed[i];
    if (before == null || after == null || before === after) continue;

    const lo = Math.max(0, i - WINDOW);
    const hi = Math.min(segments.length - 1, i + WINDOW);
    cutIndices.push(findChangepoint(segments, lo, hi, before, after));
  }

  // 3. Build sections between the cuts, labelling each from its own text.
  const starts = [0, ...cutIndices.filter((c) => c > 0)];
  const unique = [...new Set(starts)].sort((x, y) => x - y);

  let sections: SurahSection[] = unique.map((startIndex, i) => {
    const endIndex = unique[i + 1] ?? segments.length;
    const slice = segments.slice(startIndex, endIndex);
    const text = slice.map((s) => s.text).join(" ");
    const detected = detectAyahRange(text);

    // The section's own text is what names it — the coarse pass only decided
    // where it begins. A section whose text matches nothing is dropped below.
    const number = detected?.surahNumber ?? 0;
    const span = number
      ? ayahSpan(arabicWords(text), number)
      : { ayahStart: null, ayahEnd: null };

    return {
      surahNumber: number,
      surahName: (number ? surahName(number) : "") ?? "",
      startSeconds: segments[startIndex].startSeconds,
      endSeconds: unique[i + 1] ? segments[endIndex].startSeconds : null,
      ayahStart: span.ayahStart,
      ayahEnd: span.ayahEnd,
      confidence: detected?.confidence ?? 0,
    };
  });

  sections = sections.filter((s) => s.surahNumber > 0);
  if (sections.length === 0) return [];

  // 4. Fold away sections too short to be worth their own track, and any that
  // repeat the surah before them (a seam the refinement moved past).
  const merged: SurahSection[] = [];
  for (const section of sections) {
    const previous = merged[merged.length - 1];
    const end = section.endSeconds ?? Infinity;
    const tooShort = end - section.startSeconds < minSectionSeconds;

    if (previous && previous.surahNumber === section.surahNumber) {
      previous.endSeconds = section.endSeconds;
      continue;
    }
    if (tooShort && merged.length === 0 && sections.length > 1) {
      // A short opening (the Fatihah) belongs to the recitation that follows.
      continue;
    }
    if (tooShort && previous) {
      previous.endSeconds = section.endSeconds;
      continue;
    }
    merged.push({ ...section });
  }

  // The first section always starts at the beginning: anything dropped above
  // was folded into it, and its audio still has to be part of some track.
  if (merged.length > 0) merged[0].startSeconds = 0;

  return merged;
}
