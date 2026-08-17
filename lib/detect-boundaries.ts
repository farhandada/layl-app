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
import {
  FATIHAH_SURAH_NUMBER,
  MAX_FATIHAH_SECONDS,
  surahName,
} from "@/lib/surahs";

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

/**
 * Shortest run `findSections` should keep as a section of its own, for either
 * caller that needs a Fatihah recitation to survive as its own section rather
 * than folded into whatever follows it.
 *
 * Measured on a real recording: the default (60s) reported three sections and
 * no Fatihah at all, while 15s surfaced it at 0-43s with confidence 1.000. A
 * Fatihah recitation runs roughly 30-90 seconds, so 20 clears the shortest by
 * a margin while still folding away anything too brief to be real recitation.
 * Shorter spurious matches are handled before this by MIN_RUN_WINDOWS and
 * after it by the confidence filter, neither of which this changes.
 *
 * Both the picker preview and the actual splitter need this: folding a
 * Fatihah into its neighbour at the default floor doesn't just lose the
 * ability to offer trimming it — `findSections`'s own merge step (below)
 * treats a same-surah section right after a folded one as a refinement
 * artifact and silently extends the earlier one's boundary to cover it,
 * discarding its ayah range. That's correct when it *is* an artifact of the
 * same take; it's wrong when the fold happened to erase a real rakah
 * boundary. Keeping Fatihah as its own section avoids the ambiguity rather
 * than trying to resolve it after the fact.
 */
export const SECTION_FLOOR_SECONDS = 20;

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
 * Matched words that count as recited whatever fraction of the ayah they are.
 *
 * A fraction on its own asks the wrong question of a long ayah: Al-Hashr 23 is
 * 19 words, a 1:48 recording of 21–24 transcribed 8 of them in an unbroken run,
 * and 8/19 = 0.421 — under the bar, so the ayah was reported as not recited at
 * all. Nine words in a row of a 19-word ayah is not a coincidence; it's a bad
 * transcript of a real recitation, and mujawwad is *always* a bad transcript
 * (see WHISPER_VERIFY_MODEL). The longer the ayah, the more evidence a fraction
 * throws away, which is backwards.
 *
 * Swept by `pnpm test:ayah-span` over the recordings the fraction was tuned on
 * plus this one. 4 is where Al-Hashr 24 (a 4-word run) is picked up and where
 * every previously-correct end stays correct; the Adh-Dhariyat and Al-Isra
 * blow-outs that a looser *fraction* caused only reappear at 2. What makes an
 * absolute bar safe at all is that the transcript is now consumed in order —
 * see ayahSpan — so a common phrase can no longer be evidence for every ayah
 * that contains it.
 */
const MIN_PRESENT_RUN = 4;

/**
 * Ayat that may be skipped inside one chain before it counts as two passages.
 *
 * Whisper destroys ayat in stretches, not one at a time — three consecutive
 * short ayat of mangled mujawwad is ordinary — so a chain has to be able to step
 * over them. It stays a small number because the gap is also what stops a
 * coincidence far away in the surah from joining the chain and dragging the end
 * with it: Adh-Dhariyat 1–30 becomes 1–46 the moment this is unbounded.
 */
const MAX_PRESENT_GAP = 4;

/** Where an ayah was found in the transcript, and how much of it was. */
type Present = {
  ayah: number;
  ayahWords: number;
  run: number;
  start: number;
  end: number;
};

/**
 * The longest run of `ayahWords` anywhere in `words`, and where it sat.
 *
 * Earliest-longest: ties keep the leftmost match, which matters because the
 * position is what the chaining below reasons about.
 */
function longestRun(
  ayahWords: string[],
  words: string[],
): { run: number; start: number; end: number } {
  return { ...runOf(ayahWords, words) };
}

/**
 * The same measure as a bare length, for callers placing a single transcript
 * line against a surah rather than measuring a whole section — see
 * lib/surah-only.ts. Kept here so there is one implementation of "how much of
 * this ayah is in this text", which is the thing several bugs came from having
 * two of.
 */
export function longestRunIn(ayahWords: string[], words: string[]): number {
  return runOf(ayahWords, words).run;
}

function runOf(
  ayahWords: string[],
  words: string[],
): { run: number; start: number; end: number } {
  let best = 0;
  let start = 0;

  for (let t = 0; t < words.length; t++) {
    if (words.length - t <= best) break;
    for (let i = 0; i < ayahWords.length; i++) {
      if (ayahWords.length - i <= best) break;
      if (!wordsMatch(ayahWords[i], words[t])) continue;
      let run = 1;
      while (
        i + run < ayahWords.length &&
        t + run < words.length &&
        wordsMatch(ayahWords[i + run], words[t + run])
      ) {
        run++;
      }
      if (run > best) {
        best = run;
        start = t;
      }
    }
  }

  return { run: best, start, end: start + best };
}

/**
 * The best-supported chain of ayat: increasing in ayah number *and* in position
 * in the transcript, with no two ayat claiming the same words.
 *
 * This is the part that makes a loose presence bar safe. Scoring each ayah
 * against the whole transcript on its own lets one phrase be evidence for every
 * ayah containing it — Al-Hashr 22 and 23 open on the same seven words, so a
 * recording of 22 alone "contains" 23, and reciting 1–22 of Al-Isra reported
 * 1–45. Recitation is sequential, so the reading is the heaviest chain that
 * actually advances through both the surah and the recording; a coincidence
 * elsewhere can't lengthen it, because it would have to fall in the right place
 * as well as the right order.
 *
 * Weighted by matched words rather than by ayah count, so one long unmistakable
 * quotation outranks several short accidental ones.
 */
function heaviestChain(present: Present[]): Present[] {
  if (present.length === 0) return [];

  const weight = present.map((p) => p.run);
  const from = present.map(() => -1);

  for (let i = 0; i < present.length; i++) {
    for (let j = 0; j < i; j++) {
      if (present[i].ayah - present[j].ayah > MAX_PRESENT_GAP + 1) continue;
      // The words that evidence ayah i must come after the ones spent on j.
      if (present[i].start < present[j].end) continue;
      if (weight[j] + present[i].run > weight[i]) {
        weight[i] = weight[j] + present[i].run;
        from[i] = j;
      }
    }
  }

  let last = 0;
  for (let i = 1; i < present.length; i++) if (weight[i] > weight[last]) last = i;

  const chain: Present[] = [];
  for (let i = last; i !== -1; i = from[i]) chain.push(present[i]);
  return chain.reverse();
}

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
 *
 * The transcript is read **once, in order**, and a run of words is evidence for
 * at most one ayah. Scoring every ayah against the whole text independently is
 * what made a looser bar dangerous: Al-Hashr 22 and 23 open on the same seven
 * words, so a recording of 22 alone "contains" 23 as well, and across a whole
 * surah that kind of reuse is what turned 30 ayat of Adh-Dhariyat into 46.
 * Recitation is sequential, so consuming the transcript sequentially is both
 * more faithful and what lets MIN_PRESENT_RUN exist.
 */
export function ayahSpan(
  words: string[],
  surah: number,
  // Exported and parameterised for `pnpm test:ayah-span`, which sweeps this
  // rather than asserting it — the same treatment the Fatihah length bound gets
  // in test:track-cleanup. Callers in the app pass nothing.
  minPresentRun: number = MIN_PRESENT_RUN,
): { ayahStart: number | null; ayahEnd: number | null } {
  const ayat = loadBySurah().get(surah);
  if (!ayat || words.length === 0) return { ayahStart: null, ayahEnd: null };

  const present: Present[] = [];

  for (const ayah of ayat) {
    if (ayah.words.length === 0) continue;

    const { run, start, end } = longestRun(ayah.words, words);

    // Two words minimum so the two-word ayat that open Adh-Dhariyat can register
    // at all. Past that, either a decent fraction of the ayah survived or enough
    // consecutive words did that the fraction is only measuring how badly the
    // recitation was transcribed.
    if (run < 2) continue;
    if (run < minPresentRun && run / ayah.words.length < AYAH_PRESENT_FRACTION) {
      continue;
    }

    present.push({ ayah: ayah.ayah, ayahWords: ayah.words.length, run, start, end });
  }

  const chain = heaviestChain(present);
  if (chain.length === 0) return { ayahStart: null, ayahEnd: null };

  let lowest = chain[0].ayah;
  const highest = chain[chain.length - 1].ayah;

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
 * `minSectionSeconds` defaults to folding a short opening away, which suits a
 * one-off caller that just wants "what surah is this, roughly". Every caller
 * that has to reason about individual sections — deciding what to split into
 * its own track, or what to offer trimming — passes `SECTION_FLOOR_SECONDS`
 * instead, so a real Fatihah recitation survives as a section rather than
 * disappearing into whichever surah follows it. See that constant for why.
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

/** "Aameen" as lib/arabic.ts normalises آمين and أمين. */
const AAMEEN = "امين";
/** What whisper writes when it renders the same word in Latin script. */
const AAMEEN_LATIN = /^a+m[ei]+n$/i;
/**
 * Longest a plausible aameen runs, drawn out. A segment longer than this that
 * still looks like one is something else, and cutting it would take audio with
 * it.
 */
const MAX_AAMEEN_SECONDS = 6;
/** How far after the seam a segment can start and still count as adjacent to it. */
const MAX_AAMEEN_GAP_SECONDS = 0.5;

/**
 * Collapses runs of a repeated letter, so a drawn-out آمييين folds onto آمين.
 *
 * Aameen is held and elongated, and whisper spells that out literally — far
 * enough out that wordsMatch's edit budget alone rejects it (امييين is two
 * deletions from امين, and a four-letter word only allows one). Applied only
 * to the aameen test below, never to matching against the corpus.
 */
function collapseRuns(word: string): string {
  return word.replace(/(.)\1+/g, "$1");
}

/** Whether a transcript line is an aameen and nothing else. */
function isAameenOnly(text: string): boolean {
  const words = arabicWords(text);
  // wordsMatch rather than equality, for the same reason the matchers use it:
  // whisper mangles what it hears over melisma.
  if (words.length > 0) return words.every((w) => wordsMatch(collapseRuns(w), AAMEEN));

  // Nothing Arabic survived normalisation, so this is either Latin or noise.
  // Punctuation is stripped first: whisper ends the line "Ameen."
  const latin = text.replace(/[^a-z]/gi, "");
  return latin.length > 0 && AAMEEN_LATIN.test(latin);
}

/**
 * Extends a Fatihah section's end over the "aameen" said straight after it.
 *
 * Aameen is not Qur'anic text, so no matcher claims it and the seam lands
 * before it — which leaves it at the head of the surah that follows, and means
 * excluding the Fatihah still leaves you hearing it.
 *
 * Deliberately conservative: it only swallows a line that is *nothing but*
 * aameen, and only one adjacent to the seam. Whisper sometimes runs the aameen
 * into the basmala behind it, and eating a second of real recitation is a worse
 * outcome than leaving an aameen in — the same trade this file makes about
 * labels everywhere else. When the transcript doesn't show a clean one, the
 * original end is returned unchanged.
 */
export function extendPastAameen(
  endSeconds: number,
  segments: TranscriptSegment[],
): number {
  let end = endSeconds;
  let grown = 0;

  for (const segment of segments) {
    // The seam is itself some segment's own start offset, hence the slack.
    if (segment.startSeconds < end - 0.01) continue;
    if (segment.startSeconds > end + MAX_AAMEEN_GAP_SECONDS) break;
    if (!isAameenOnly(segment.text)) break;
    if (grown + (segment.endSeconds - end) > MAX_AAMEEN_SECONDS) break;

    grown += segment.endSeconds - end;
    end = segment.endSeconds;
  }

  return end;
}

/**
 * How much of a transcript line has to be Al-Fatihah to count towards a run.
 *
 * Measured line by line across a real Taraweeh recording. Whisper mangles the
 * middle of a melodic Fatihah badly enough that interior lines score 0.000,
 * so this can't be a rule about every line — hence the run, and the gap
 * tolerance below. What it is set against is the closing line ("sirat
 * alladhina an'amta alayhim…"), which scored 0.500, 0.556, 0.600 and 0.778
 * across four rakahs, while every line after a Fatihah ended scored exactly
 * 0.000 against it. 0.5 sits on the weakest true positive with the negatives
 * nowhere near.
 *
 * Raising it fragments the runs rather than removing false ones: at 0.6 the
 * six real recitations came back as spans of 15-60s instead of 40-62s, and
 * the short ones fall under MIN_FATIHAH_RUN_SECONDS and vanish.
 */
const FATIHAH_LINE_COVERAGE = 0.5;

/**
 * Shortest and longest a run of Fatihah-looking lines may span to be believed.
 *
 * The floor is what keeps this from firing on a coincidence: "ar-rahman
 * ar-raheem" is Al-Fatihah 3 and also Al-Baqarah 163, so a single line
 * anywhere in the Qur'an can score 1.000 against Al-Fatihah. A whole
 * recitation of it cannot be over in twenty seconds, and a stray line is never
 * anywhere near that long. Measured across the six rakahs of the recording
 * this was built against, the real ones run 40, 52, 54, 54, 60 and 62 seconds.
 */
const MIN_FATIHAH_RUN_SECONDS = 20;

/** How long a break inside a run is still the same recitation of it. */
const FATIHAH_RUN_GAP_SECONDS = 20;

/**
 * Every recitation of Al-Fatihah in a transcript, found line by line.
 *
 * Deliberately not derived from `findSections`. Segmentation is built to
 * answer "which surah is this stretch", and it is good at that on stretches
 * that last minutes — but a Fatihah is under a minute, which is one or two of
 * its coarse windows, so the smoothing pass that (correctly) discards
 * one-window blips discards real Fatihahs with them. Measured on a six-rakah
 * Taraweeh recording: `findSections` surfaced three of the six, and the three
 * it missed are simply invisible to anything reading its output — which is
 * why "cut the Fatihah" kept leaving Fatihahs in.
 *
 * Reading the lines directly has no such floor. A Fatihah is short but it is
 * also unmistakable: `MIN_FATIHAH_RUN_SECONDS` explains why a coincidental
 * match can't reach the bar.
 *
 * Each end is pushed out over the aameen, since that belongs to the opening
 * being dropped and no matcher claims it.
 */
export function findFatihahRecitations(
  segments: TranscriptSegment[],
): { startSeconds: number; endSeconds: number }[] {
  const runs: { startSeconds: number; endSeconds: number; lines: number }[] = [];

  for (const segment of segments) {
    const coverage = surahCoverage(arabicWords(segment.text), FATIHAH_SURAH_NUMBER);
    if (coverage < FATIHAH_LINE_COVERAGE) continue;

    const last = runs[runs.length - 1];
    // Whisper mangles the middle of a melodic Fatihah badly enough that two
    // interior lines can score zero, so a run is allowed to skip over them
    // rather than being broken in half by them.
    if (last && segment.startSeconds - last.endSeconds <= FATIHAH_RUN_GAP_SECONDS) {
      last.endSeconds = segment.endSeconds;
      last.lines++;
      continue;
    }

    runs.push({
      startSeconds: segment.startSeconds,
      endSeconds: segment.endSeconds,
      lines: 1,
    });
  }

  return runs
    .filter((r) => {
      const span = r.endSeconds - r.startSeconds;
      // Two lines minimum as well as the length: one long line that happens to
      // quote Al-Fatihah is a quotation, not a recitation of it.
      return (
        r.lines >= 2 &&
        span >= MIN_FATIHAH_RUN_SECONDS &&
        span <= MAX_FATIHAH_SECONDS
      );
    })
    .map((r) => ({
      startSeconds: r.startSeconds,
      endSeconds: extendPastAameen(r.endSeconds, segments),
    }));
}

/** One or more sections that should become a single track. */
export type SurahGroup = {
  surahNumber: number;
  surahName: string;
  ayahStart: number | null;
  ayahEnd: number | null;
  /** The weakest member's score — a group is only as trusted as its worst seam. */
  confidence: number;
  /** The section(s) making up this group, in the order recited. More than one
   *  means the same surah was picked back up in a later rakah. */
  sections: SurahSection[];
};

/**
 * Groups sections into what should become one track each.
 *
 * Two things happen here, both aimed at the same failure mode: a recording
 * split naively at every seam turns a normal Taraweeh reading into a pile of
 * mislabelled fragments.
 *
 * 1. Al-Fatihah is dropped. It opens a rakah rather than being a subject of
 *    the recording, and that's just as true the fifth time it's recited as
 *    the first — unless it's the *only* thing recited, in which case it's
 *    what the recording actually is.
 * 2. A surah recited again later is only folded into its earlier section when
 *    the pickup is a genuine continuation: the new section's first ayah is
 *    exactly the one after where the last section of that surah left off.
 *    Anything else recorded under the same surah number — a gap, an overlap,
 *    numbers running backwards — is kept as its own group instead of being
 *    guessed into a range that misstates what's actually on the recording.
 *    (Concretely: ayah 165-173 followed later by 1-86 of the same surah is
 *    not a continuation, and is kept as two groups rather than merged into a
 *    nonsense 1-173.)
 *
 * `combine: false` turns off rule 2 — every trusted section becomes its own
 * group — for when the rakahs are wanted as separate tracks on purpose.
 */
export function groupContinuations(
  sections: SurahSection[],
  { combine = true }: { combine?: boolean } = {},
): SurahGroup[] {
  const withoutFatihah = sections.filter(
    (s) => s.surahNumber !== FATIHAH_SURAH_NUMBER,
  );
  // Unless Fatihah is the whole recording, in which case it's the subject.
  const content = withoutFatihah.length > 0 ? withoutFatihah : sections;

  const groups: SurahGroup[] = [];
  // The most recent group seen for each surah, so a later section can be
  // tested against where that surah last left off — regardless of what other
  // surahs (or a dropped Fatihah) sit between them in time.
  const openGroup = new Map<number, SurahGroup>();

  for (const section of content) {
    const pending = combine ? openGroup.get(section.surahNumber) : undefined;
    const continues =
      pending !== undefined &&
      pending.ayahEnd !== null &&
      section.ayahStart !== null &&
      section.ayahStart === pending.ayahEnd + 1;

    if (continues && pending) {
      pending.sections.push(section);
      pending.ayahEnd = section.ayahEnd;
      pending.confidence = Math.min(pending.confidence, section.confidence);
      continue;
    }

    const group: SurahGroup = {
      surahNumber: section.surahNumber,
      surahName: section.surahName,
      ayahStart: section.ayahStart,
      ayahEnd: section.ayahEnd,
      confidence: section.confidence,
      sections: [section],
    };
    groups.push(group);
    openGroup.set(section.surahNumber, group);
  }

  return groups;
}
