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
import { arabicWords, levenshtein, wordsMatch } from "@/lib/arabic";
import { ENVELOPE_RATE, PAUSE_DEPTH_DB } from "@/lib/audio-onset";
import { EDGE_PAUSE_SECONDS } from "@/lib/talk-trim-guard";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { detectAyahRange, placeWords, type PlacedWord } from "@/lib/detect-ayah";
import { BASMALA_WORDS, hasPrependedBasmala, loadBySurah } from "@/lib/quran-corpus";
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
    // ayahStart/ayahEnd are left blank here and filled in once merging (step 4)
    // has settled each section's final extent — see the comment there.
    const number = detected?.surahNumber ?? 0;

    return {
      surahNumber: number,
      surahName: (number ? surahName(number) : "") ?? "",
      startSeconds: segments[startIndex].startSeconds,
      endSeconds: unique[i + 1] ? segments[endIndex].startSeconds : null,
      ayahStart: null,
      ayahEnd: null,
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

  // ayahStart/ayahEnd are measured here, once each section's extent is final,
  // rather than in step 3. Measuring per raw slice and keeping only the first
  // slice's span on merge silently truncated the range: a coarse-pass cut
  // through the middle of one continuous Al-Baqarah recitation split it into
  // two same-surah slices that step 4 correctly stitches back into one
  // section, but the merged section kept only the first slice's 1-14 while the
  // full text — 505 words, ayat 1 through 31 — was sitting right there unread.
  // ayahSpan already reasons about a whole passage read in order; it should
  // see the section's whole text, not a fragment of it.
  for (const section of merged) {
    const end = section.endSeconds ?? Infinity;
    const text = segments
      .filter((s) => s.startSeconds >= section.startSeconds && s.startSeconds < end)
      .map((s) => s.text)
      .join(" ");
    const span = ayahSpan(arabicWords(text), section.surahNumber);
    section.ayahStart = span.ayahStart;
    section.ayahEnd = span.ayahEnd;
  }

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

/** A heard word with the moment it began, in the caller's own offsets. */
type TimedWord = {
  word: string;
  startSeconds: number;
  /** Measured, or null when the transcript only knows when words began. */
  endSeconds: number | null;
  lineEndSeconds: number;
};

/**
 * The transcript as one run of normalised words, each with a time.
 *
 * From whisper's own per-word onsets where the transcript carries them
 * (`{ fine: true }`), and otherwise spread evenly across the line. Measured
 * on two real recordings the two agree to within two seconds, which says less
 * about the even spread being good than about whisper's onsets not being a
 * measurement — see `findFatihahRecitations`.
 */
function timedWords(segments: TranscriptSegment[]): TimedWord[] {
  const out: TimedWord[] = [];
  for (const segment of segments) {
    const span = segment.endSeconds - segment.startSeconds;
    const raw = segment.words?.length
      ? segment.words
      : segment.text
          .split(/\s+/)
          .filter(Boolean)
          .map((text, i, all) => ({
            text,
            startSeconds: segment.startSeconds + (span * i) / all.length,
          }));
    for (const item of raw) {
      const endSeconds =
        "endSeconds" in item && typeof item.endSeconds === "number" ? item.endSeconds : null;
      for (const word of arabicWords(item.text)) {
        out.push({
          word,
          startSeconds: item.startSeconds,
          endSeconds,
          lineEndSeconds: segment.endSeconds,
        });
      }
    }
  }
  return out;
}

/**
 * Fewest placed words, and fewest different ayat, for a stretch of Al-Fatihah
 * to count as a recitation of it rather than a phrase it shares.
 *
 * "Ar-rahman ar-raheem" is Al-Fatihah 3 and also Al-Baqarah 163; "al-hamdu
 * lillahi rabbi l-alameen" closes Az-Zumar and As-Saffat. Neither can reach
 * here, and not because of these numbers: `placeWords` gives a word to the
 * passage it was recited in, so a phrase inside a surah belongs to that surah
 * and is never left over to be read as Al-Fatihah. The floor is for what does
 * get left over — a few stray words between two passages that happen to line
 * up with the most-quoted seven ayat there are.
 */
const MIN_FATIHAH_WORDS = 8;
const MIN_FATIHAH_AYAT = 3;

/** Unplaced words a recitation of it may contain and still be one recitation. */
const FATIHAH_WORD_GAP = 12;

/**
 * How far back a recitation's start is moved to cover an opening that was
 * heard but not placed, in words and in seconds.
 *
 * The first words of a Fatihah are the ones a transcript mangles — the
 * Basmala said under the breath, "al-hamdu" run into it — so the first word
 * *placed* is often ayah 2 or later with a fragment or two of the opening
 * sitting unplaced in front. Only words that read as its opening are taken,
 * and only a few: the words in front may instead be the tail of the surah
 * before, and taking those is deleting recitation.
 */
const FATIHAH_REACH_BACK_WORDS = 6;
const FATIHAH_REACH_BACK_SECONDS = 15;

/**
 * Silence left in front of the surah where a cut ends, so the first syllable
 * after it is not clipped. The same quarter-second the leading-silence trim
 * leaves, for the same reason.
 */
const CUT_PRE_ROLL_SECONDS = 0.25;
/** And how much of the pause after the surah's last word a cut leaves on it. */
const CUT_POST_ROLL_SECONDS = 0.4;
/** Unplaced words either side of a measured Fatihah that may belong to it. */
const FATIHAH_EDGE_WORDS = 6;
/**
 * The longest unplaced word a cut may pass on its way to the widest pause,
 * unless nothing of the surah can be inside it (the caller works that out
 * from where the surah's words fall in their ayat: see findFatihahRecitations).
 * An aameen is a word: measured on real Taraweeh uploads, Nov 22 2026, 1.0 to
 * 3.0 seconds. On a YouTube Ta-Ha rakah the model wrote the aameen and the
 * surah's opening letters, "Ta-Ha" drawn out, as one token 10.6 seconds long
 * ("آمطها"), and the widest pause came after it: the cut would have taken
 * Ta-Ha 1 with the Fatihah. Anything this long is more than an aameen, so the
 * cut stops before it and leaves the aameen in — the direction it may be
 * wrong in. Surahs that open on letters (Alif-Lam-Mim, Ya-Sin, Ha-Mim…) are
 * the ones that fuse like this, being read as letter names, slowly.
 */
const MAX_EDGE_WORD_SECONDS = 6;

/**
 * The fewest words the ayah before an excerpt's first must have, so that it
 * can't have been said inside a token the cut passes. Ayah 1 of Ar-Rahman
 * and Ta-Ha is one word, the muqatta'at a few letters, and both were once
 * fused into an aameen (MAX_EDGE_WORD_SECONDS); the ayat before the four
 * excerpts that bought `excerptOpening` had 6 words and more.
 */
const MIN_HIDDEN_AYAH_WORDS = 4;
/**
 * How near ayah 1's voice a frame must be to count as said, not echoed, when
 * `keptBeforeOpening` weighs an aameen against a Basmala. Measured Nov 28
 * 2026: Basmalas before ayah 1 4.2-4.8s at this, a hall aameen 2.5s.
 */
const VOICED_WITHIN_DB = 10;
/** The widest gap `openingReadBack` reads across between Fatihah words. */
const MAX_READ_BACK_GAP_SECONDS = 2;
/** The longest quiet an aameen comes after, from the Fatihah's ending (2.5s measured). */
const MAX_AAMEEN_QUIET_SECONDS = 3;
/** The least voice near ayah 1's level a stretch needs before it is kept. */
const MIN_KEPT_VOICE_SECONDS = 1;
/** How near a measured "ad-dallin"'s start a stretch of voice must begin to be it. */
const DALLIN_ONSET_SECONDS = 1;
/**
 * The least voice a fused token must hold between the surah's last placed
 * word and a pause, for the pause to fall after the word's rest rather than
 * between two of its words.
 */
const MIN_FUSED_TAIL_SECONDS = 0.5;
/** "Allahu akbar", in words, for `ayahEndsInToken`'s allowance. */
const TAKBIR_WORDS = 2;
/** How close the takbir's "Allahu" sits to its "akbar" to be taken with it (0.12-0.14s measured). */
const TAKBIR_JOIN_SECONDS = 0.5;
/** How much voice the opening word fused onto the end of an "ad-dallin" may hold. */
const MAX_FUSED_WORD_SECONDS = 3;
/** How much voice an aameen fused ahead of the surah's first word may hold. */
const MAX_FUSED_AAMEEN_SECONDS = 3.5;

/**
 * Whether a measured token opens on "ad-dallin", with or without the "wa la"
 * fused on: "الضالين", "ولالضلي", "الضا", and "الطامي", the model writing
 * ط for the drawn-out ض; "ضاليمن" with no article (Abualnaja's Aal-E-Imran
 * 122, Nov 28 2026), and "الضي" then "لينمن", its halves apart (156).
 */
function readsAsDallin(token: string): boolean {
  return [token, token.replace(/^و/, ""), token.replace(/^ول/, "")].some(
    (t) =>
      (t.length >= 4 && wordsMatch(t.slice(0, 4), "الضا")) ||
      // The article dropped: "ضاليمن", ad-dallin and aameen as one token.
      (/^[ضظط]/.test(t) && t.length >= 3 && wordsMatch(t.slice(0, 3), "ضال")) ||
      // Its second half, alone or with the aameen fused on: "لين", "لينمن".
      /^ا?لين(ا?مي?ن)?$/.test(t),
  );
}

/** One word of an ayah's opening as the CTC model writes it, short ones included. */
function sameWord(heard: string, expected: string): boolean {
  return wordsMatch(heard, expected) ||
    (Math.min(heard.length, expected.length) >= 2 && Math.max(heard.length, expected.length) <= 3 &&
      levenshtein(heard, expected) <= 1);
}

/**
 * Where the surah starts again after an opening Fatihah, when it is taken up
 * past ayah 1 (an excerpt) and the words between are the Fatihah's: the
 * index of the ayah's first word, and whether that word was fused onto the
 * end of a longer token (the aameen). Null unless every part of that holds.
 *
 * `after` is the first word placed; its ayah's words before it, at most two,
 * must be heard just ahead of it, unplaced. They are short ("يا", "قل"),
 * which is why the matcher left them: Al-Baqarah 153 and 40 resume on "يا"
 * (one corpus word with what follows, "يا أيها" and "يا بني"),
 * Al-Anbiya 42 on "قل" written as the tail of "امنقل". The ayah before must
 * be too long to hide in a token (MIN_HIDDEN_AYAH_WORDS), and every token
 * between must be the Fatihah's ending (ad-dallin, an aameen), so a fused
 * "aameen + Ta-Ha" is never passed.
 */
function excerptOpening(
  words: TimedWord[],
  placed: (PlacedWord | null)[],
  last: number,
  k: number,
  after: PlacedWord,
  /** The ayah before `after`'s was heard before the Fatihah: none can hide. */
  heardBefore = false,
): { index: number; fused: "aameen" | "dallin" | null } | null {
  if (after.ayah <= 1 || after.wordOfAyah > 2) return null;
  const ayat = loadBySurah().get(after.surah);
  // Ayah 1 as recited after the Fatihah: the corpus prints the Basmala into it.
  const hidden = (ayat?.[after.ayah - 2]?.words.length ?? 0) -
    (after.ayah === 2 && hasPrependedBasmala(after.surah) ? BASMALA_WORDS : 0);
  if (!heardBefore && hidden < MIN_HIDDEN_AYAH_WORDS) return null;
  const opening = ayat?.[after.ayah - 1]?.words ?? [];
  let j = k - 1;
  let wi = after.wordOfAyah - 1;
  let fused = false;
  while (wi >= 0) {
    if (j <= last || placed[j] !== null) return null;
    const heard = words[j].word;
    // The corpus writes "يا أيها" as one word, the model as two. Tried
    // first: "ايها" alone is a letter from "يايها", and taken for it, it
    // left "يا" over as a word nothing explained (Aal-E-Imran 156).
    if (j - 1 > last && placed[j - 1] === null && sameWord(words[j - 1].word + heard, opening[wi])) {
      wi--;
      j -= 2;
      continue;
    }
    if (sameWord(heard, opening[wi])) {
      wi--;
      j--;
      continue;
    }
    if (wi === 0 && opening[0].length >= 2 && heard.length > opening[0].length + 1 && heard.endsWith(opening[0])) {
      fused = true;
      break;
    }
    return null;
  }
  const index = fused ? j : j + 1;
  const between = words.slice(last + 1, index);
  if (between.length > FATIHAH_EDGE_WORDS) return null;
  // Only what the Fatihah ends with may be between: its "wa la d-dallin",
  // drawn out however long, and an aameen. Anything else might be the surah
  // — a word or two of it misplaced, a short ayah fused into an aameen.
  for (let b = last + 1; b < index; b++) {
    if (placed[b] !== null) return null;
    const w = words[b].word;
    if (!readsAsDallin(w) && !wordsMatch(w, AAMEEN) && !["و", "ولا", "لا"].includes(w)) return null;
  }
  if (!fused) return { index, fused: null };
  // The token the opening is fused onto begins as the aameen ("امنقل") or
  // as "ad-dallin" itself, aameen and all ("الضالينمالحج").
  const token = words[index].word;
  if (opensWith(token, AAMEEN)) return { index, fused: "aameen" };
  if (readsAsDallin(token)) return { index, fused: "dallin" };
  return null;
}

/**
 * What the reciter says between a Fatihah and ayah 1 that is not the
 * Fatihah's: the voice after its last placed word, as stretches between real
 * pauses (EDGE_PAUSE_SECONDS, PAUSE_DEPTH_DB under ayah 1's own voice). A
 * stretch begun at the last placed word or at a measured "ad-dallin" is the
 * Fatihah's ending, however long; one aameen may follow as a stretch of its
 * own, at most MAX_FUSED_AAMEEN_SECONDS of voice. Anything after that — the Basmala, 4.8-5.4s on
 * the recordings that bought this — is kept: the cut ends in the pause
 * before it. Null when nothing is. An aameen left long by a hall's echo is
 * kept too, the direction this may be wrong in.
 */
function keptBeforeOpening(
  env: ArrayLike<number>,
  fatihahEnd: number,
  /** Where unplaced tokens reading as "ad-dallin" begin. */
  dallin: number[],
  opening: TimedWord,
): number | null {
  const rate = ENVELOPE_RATE;
  const wordFrom = Math.max(0, Math.floor(opening.startSeconds * rate));
  const wordTo = Math.min(env.length - 1, Math.ceil((opening.endSeconds ?? opening.startSeconds) * rate));
  if (wordTo < wordFrom) return null;
  let voice = -Infinity;
  for (let f = wordFrom; f <= wordTo; f++) voice = Math.max(voice, env[f]);
  const quiet = voice - PAUSE_DEPTH_DB;
  const need = Math.round(EDGE_PAUSE_SECONDS * rate);
  // Voiced stretches from the Fatihah's end to ayah 1, split at real pauses.
  const stretches: { from: number; to: number }[] = [];
  let run = 0;
  let open: { from: number; to: number } | null = null;
  for (let f = Math.max(0, Math.floor(fatihahEnd * rate)); f < wordFrom; f++) {
    if (env[f] < quiet) {
      run++;
      if (run >= need && open) {
        stretches.push(open);
        open = null;
      }
      continue;
    }
    run = 0;
    if (open) open.to = f;
    else open = { from: f, to: f };
  }
  // A stretch still open runs into ayah 1 itself: measured up to the word.
  if (open) stretches.push({ from: open.from, to: wordFrom });
  // A stretch's length is its voice near ayah 1's level, not the echo it
  // leaves: Abualnaja's Al-Anfal aameen rings on in the hall for 4s, 2.5s of
  // it within 10 dB of his voice.
  const loud = voice - VOICED_WITHIN_DB;
  let aameen = false;
  for (let i = 0; i < stretches.length; i++) {
    const from = stretches[i].from / rate;
    // The Fatihah's own ending: begun at its last placed word, or where the
    // model began an "ad-dallin".
    if (from <= fatihahEnd + EDGE_PAUSE_SECONDS || dallin.some((t) => Math.abs(from - t) <= DALLIN_ONSET_SECONDS)) continue;
    let frames = 0;
    for (let f = stretches[i].from; f <= stretches[i].to; f++) if (env[f] >= loud) frames++;
    // A click or a breath, not a word: Gebril's Al-Hajj had a 0.04s one
    // between the Fatihah and the aameen, and it took the aameen's place. By
    // how long it lasts, not how loud: Ahmed Ali's Al-Isra aameen is 1.7s
    // at 10 dB under his voice, and read as a click its Basmala took the
    // aameen's place instead.
    if ((stretches[i].to - stretches[i].from + 1) / rate < EDGE_PAUSE_SECONDS) continue;
    // The aameen follows the Fatihah closely: measured gaps 0.3-2.5s
    // (Gebril's Al-Hajj the widest). After a long quiet it is the next thing
    // said, a Basmala: Ahmed Ali's Night Fourteen Al-Isra had his aameen
    // inside the "ad-dallin" stretch, then 9.5s of quiet, then a Basmala of
    // 3.2s at this level, which took the aameen's place and was cut.
    const quietBefore = i > 0 ? (stretches[i].from - stretches[i - 1].to) / rate : 0;
    if (!aameen && frames / rate <= MAX_FUSED_AAMEEN_SECONDS && quietBefore <= MAX_AAMEEN_QUIET_SECONDS) {
      aameen = true;
      continue;
    }
    // Kept only if it is said at the reciter's level: an aameen from far
    // off (Abualnaja's Al-Baqarah, 2s with 0.01s of it within 10 dB) is
    // not a Basmala. Every Basmala measured had 2.0s and more.
    if (frames / rate < MIN_KEPT_VOICE_SECONDS) continue;
    // From where its sound rises, not where it crosses the pause line: a
    // Basmala's "b" comes up softly (Night Fourteen: -32 dB at 53.15 against
    // -15.7, the stretch counted from 53.33), and the margin is left before it.
    let onset = stretches[i].from;
    const floor = voice - 2 * PAUSE_DEPTH_DB;
    const lowest = i > 0 ? stretches[i - 1].to + 1 : 0;
    while (onset - 1 >= lowest && env[onset - 1] >= floor) onset--;
    const gap = i > 0 ? (onset - stretches[i - 1].to) / rate : EDGE_PAUSE_SECONDS;
    return onset / rate - Math.min(gap / 2, CUT_PRE_ROLL_SECONDS);
  }
  return null;
}

/** A placed Al-Fatihah word's place in the whole surah, the Basmala's first word 0. */
function fatihahWordIndex(word: PlacedWord): number {
  const ayat = loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? [];
  return ayat.slice(0, word.ayah - 1).reduce((n, a) => n + a.words.length, 0) + word.wordOfAyah;
}

/**
 * The Fatihah words said before a run's first placed word that the matcher
 * left unplaced: read back over unplaced tokens no more than
 * FATIHAH_WORD_GAP apart, each the Fatihah word due before the last one
 * read, or one of the two before it (a word the model dropped), whole or as
 * the end or start of a token it fused ("واياستعين", "كررالحمد", "لدينااك");
 * a token that ends on one and opens on an earlier one holds the words
 * between. Null if none reads.
 */
function openingReadBack(
  words: TimedWord[],
  placed: (PlacedWord | null)[],
  first: number,
): { first: number; ayat: number[] } | null {
  const ayat = loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? [];
  const flat = ayat.flatMap((a, n) => a.words.map((w) => ({ w, ayah: n + 1 })));
  let due = fatihahWordIndex(placed[first]!);
  let at = first;
  const found: number[] = [];
  const whole = (token: string, w: string) => sameWord(token, w);
  const ends = (token: string, w: string) =>
    token.length > w.length + 1 && w.length >= 3 && wordsMatch(token.slice(-w.length), w);
  const opens = (token: string, w: string) =>
    token.length > w.length + 1 && w.length >= 4 && wordsMatch(token.slice(0, w.length), w);
  for (let j = first - 1; j >= 0 && placed[j] === null && at - j <= FATIHAH_WORD_GAP; j--) {
    if (words[at].startSeconds - (words[j].endSeconds ?? words[j].startSeconds) > MAX_READ_BACK_GAP_SECONDS) break;
    const token = words[j].word;
    let hit = -1;
    for (let k = due - 1; k >= Math.max(0, due - 3) && hit < 0; k--) {
      if (whole(token, flat[k].w) || ends(token, flat[k].w) || opens(token, flat[k].w)) hit = k;
    }
    if (hit < 0) break;
    found.push(flat[hit].ayah);
    // A token holding several of its words ("العالمينالرحمايوم", al-'alamin
    // through yawm) ends on one and opens on an earlier one: read on to it.
    if (ends(token, flat[hit].w)) {
      for (let k = hit - 1; k >= Math.max(0, hit - 6); k--) {
        if (opens(token, flat[k].w)) {
          for (let m = k; m < hit; m++) found.push(flat[m].ayah);
          hit = k;
          break;
        }
      }
    }
    due = hit;
    at = j;
  }
  return found.length ? { first: at, ayat: found } : null;
}

/** Whether a token opens on "akbar": "اكبر", or drawn out and garbled, "كرر". */
function opensTakbir(token: string): boolean {
  return (token.length >= 4 && wordsMatch(token.slice(0, 4), "اكبر")) || /^ا?كب?ر/.test(token);
}

/**
 * Where a drawn takbir's "Allahu" begins, back from its "akbar" token: the
 * pause before it, past the short dip between its two words. Measured on
 * Night Fourteen: voice 2488.75-2491.5, a dip at 2491.56, "akbar" written
 * from 2492.06. The pause nearest the token is taken when nothing word-sized
 * is voiced before it; else the one before that word. Null if neither.
 */
function takbirPause(env: ArrayLike<number>, akbar: TimedWord, limit: number): number | null {
  const near = pauseBeside(env, akbar, -1, limit);
  if (near === null) return null;
  const rate = ENVELOPE_RATE;
  const from = Math.max(0, Math.floor(akbar.startSeconds * rate));
  const to = Math.min(env.length - 1, Math.ceil((akbar.endSeconds ?? akbar.startSeconds) * rate));
  let voice = -Infinity;
  for (let f = from; f <= to; f++) voice = Math.max(voice, env[f]);
  const quiet = voice - PAUSE_DEPTH_DB;
  // The quiet the nearest pause is in, and the voice before it.
  let f = Math.round(near * rate);
  while (f > 0 && env[f] >= quiet) f--;
  while (f > 0 && env[f] < quiet) f--;
  const wordEnd = f;
  const word = { ...akbar, startSeconds: wordEnd / rate, endSeconds: wordEnd / rate };
  const earlier = pauseBeside(env, word, -1, limit);
  if (earlier === null) return near;
  return near - earlier <= MAX_FUSED_WORD_SECONDS ? earlier : near;
}

/**
 * Where a rakah's takbir begins, when the model fused it onto the Fatihah's
 * opening ("اكبرالحمد") and left that token unplaced: read back from the
 * Fatihah's first placed word over the Fatihah words due before it, in order
 * (unplaced, or one lone word the matcher put elsewhere, as "العالمين" was
 * put in Al-A'raf 149), to a token that opens on "akbar" and ends on the
 * Fatihah word due there. The index of that token, or of the "Allahu" said
 * straight before it; null unless all of it holds. The walk crosses only
 * unplaced words and lone strays, so it never reaches back into the surah:
 * on that night the stray "العالمين" was itself the last "surah" word.
 */
function takbirOpening(words: TimedWord[], placed: (PlacedWord | null)[], first: number): number | null {
  const opening = placed[first];
  if (!opening || opening.surah !== FATIHAH_SURAH_NUMBER) return null;
  const fatihah = (loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? []).flatMap((a) => a.words);
  let due = fatihahWordIndex(opening) - 1;
  let j = first - 1;
  const lone = (i: number) => {
    const at = placed[i];
    if (!at) return true;
    const kin = (n: number) => n >= 0 && n < placed.length && placed[n]?.surah === at.surah;
    return !kin(i - 1) && !kin(i + 1);
  };
  while (due >= 0 && j >= 0 && lone(j) && sameWord(words[j].word, fatihah[due])) {
    j--;
    due--;
  }
  if (due < 0 || j < 0 || placed[j] !== null) return null;
  const token = words[j].word;
  const tail = fatihah[due];
  if (token.length < tail.length + 3 || !opensTakbir(token)) return null;
  if (!wordsMatch(token.slice(-tail.length), tail)) return null;
  const allahu = j - 1;
  if (allahu >= 0 && placed[allahu] === null && words[allahu].word === "الله" &&
      words[j].startSeconds - words[allahu].endSeconds! < TAKBIR_JOIN_SECONDS) return allahu;
  return j;
}

/**
 * Where a cut may start inside a token that holds the surah's last word and
 * the Fatihah's first ("العميمالحمد"): at `at`, the first real pause after
 * the surah's last placed word, if the token (`p + 1`, just before the
 * Fatihah's first placed word) ends on the Fatihah word due there, there is
 * half a second of voice between that placed word and the pause, and at
 * most MAX_FUSED_WORD_SECONDS of voice between the pause and the Fatihah's
 * placed word. Null otherwise, and the start stays where it was.
 */
function fusedFatihahOpening(
  env: ArrayLike<number>,
  words: TimedWord[],
  placed: (PlacedWord | null)[],
  p: number,
  first: number,
  at: number,
): number | null {
  if (p + 2 !== first || at >= words[first].startSeconds) return null;
  const opening = placed[first];
  if (!opening || opening.surah !== FATIHAH_SURAH_NUMBER) return null;
  const fatihah = (loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? []).flatMap((a) => a.words);
  const index = fatihahWordIndex(opening);
  const due = index > 0 ? fatihah[index - 1] : null;
  if (!due || !words[p + 1].word.endsWith(due)) return null;
  const rate = ENVELOPE_RATE;
  const level = (from: number, to: number) => {
    let max = -Infinity;
    for (let f = Math.floor(from * rate); f <= Math.min(env.length - 1, Math.ceil(to * rate)); f++) max = Math.max(max, env[f]);
    return max;
  };
  const voice = level(words[p].startSeconds, words[p].endSeconds ?? words[p].startSeconds);
  const voicedBetween = (from: number, to: number) => {
    let n = 0;
    for (let f = Math.round(from * rate); f < Math.round(to * rate) && f < env.length; f++) if (env[f] >= voice - PAUSE_DEPTH_DB) n++;
    return n / rate;
  };
  if (voicedBetween(words[p].endSeconds!, at) < MIN_FUSED_TAIL_SECONDS) return null;
  if (voicedBetween(at, words[first].startSeconds) > MAX_FUSED_WORD_SECONDS) return null;
  return at;
}

/**
 * Whether everything after `at` (the first real pause after the surah's last
 * placed word, `p`) up to the Fatihah is not the surah, when the token after
 * that word holds the rest of its ayah and more: the token opens on the
 * ayah's *last* word, so the ayah is finished by the pause, and the surah
 * resumes after the Fatihah at the first word of the very next ayah, so no
 * ayah is unaccounted for between. Then whatever the token and the unplaced
 * words after it hold — a takbir, the Basmala, an opening the model garbled —
 * is the rakah's break and the Fatihah's, however long and however written.
 *
 * Youssef Gebril's Al-Muzzammil (TikTok, owner's report Dec 1 2026): the
 * model wrote 73:19's "sabila", the takbir and the Basmala as one 17s token,
 * 251.35-268.38, then "الحمض الرب العالمين" unplaced; the token being over
 * MAX_EDGE_WORD_SECONDS, the cut began at "ar-rahman" (273.64) and left
 * "Allahu akbar, bismillah, al-hamdu lillahi rabbil 'alamin" in. He resumes
 * at 73:20's first word after it. Half a second of the token's voice must
 * come before the pause (MIN_FUSED_TAIL_SECONDS), so the pause is after the
 * word, not between two of its syllables.
 *
 * And no more time between the pause and the Fatihah's first placed word than
 * a takbir and the Fatihah words due before it take at this reciter's own
 * pace through the rest of it (TAKBIR_WORDS): a rakah's rukuh and sujood are
 * `rukuhCuts`' to judge, with its own checks. Al-Muzzammil: 16.9s, against
 * 10 words at 1.91s (19.1s). Ahmed Ali's Night Fourteen Al-Isra, whose token
 * opening on 17:66's last word held the whole rukuh: 50.5s against 6 words.
 */
function ayahEndsInToken(
  env: ArrayLike<number>,
  words: TimedWord[],
  placed: (PlacedWord | null)[],
  p: number,
  first: number,
  last: number,
  before: PlacedWord,
  after: PlacedWord | null,
  at: number,
): boolean {
  if (!after || !after.firstOfAyah || after.surah !== before.surah || after.ayah !== before.ayah + 1) return false;
  const opening = placed[first];
  const closing = placed[last];
  if (opening?.surah !== FATIHAH_SURAH_NUMBER || closing?.surah !== FATIHAH_SURAH_NUMBER) return false;
  const due = fatihahWordIndex(opening);
  const span = fatihahWordIndex(closing) - due + 1;
  if (span < MIN_FATIHAH_WORDS) return false;
  const pace = ((words[last].endSeconds ?? words[last].startSeconds) - words[first].startSeconds) / span;
  if (words[first].startSeconds - at > (due + TAKBIR_WORDS) * pace) return false;
  const ayah = loadBySurah().get(before.surah)?.[before.ayah - 1]?.words ?? [];
  if (ayah.length === 0 || before.wordOfAyah !== ayah.length - 2) return false;
  const rate = ENVELOPE_RATE;
  const from = Math.max(0, Math.floor(words[p].startSeconds * rate));
  const to = Math.min(env.length - 1, Math.ceil((words[p].endSeconds ?? words[p].startSeconds) * rate));
  let voice = -Infinity;
  for (let f = from; f <= to; f++) voice = Math.max(voice, env[f]);
  let voiced = 0;
  for (let f = Math.round((words[p].endSeconds ?? words[p].startSeconds) * rate); f < Math.round(at * rate) && f < env.length; f++) {
    if (env[f] >= voice - PAUSE_DEPTH_DB) voiced++;
  }
  return voiced / rate >= MIN_FUSED_TAIL_SECONDS;
}

/**
 * Where a cut before an excerpt's opening ends: at the reciter's last real
 * pause before its first word. For a word fused onto the aameen, the pause is
 * looked for inside that token, back from the next word, and taken only if
 * what is voiced in the token before it is an aameen's length; otherwise null,
 * and the cut stays where it was.
 */
function endBeforeOpening(
  env: ArrayLike<number>,
  words: TimedWord[],
  opening: { index: number; fused: "aameen" | "dallin" | null },
  k: number,
): number | null {
  const first = words[opening.index];
  if (!opening.fused) {
    return pauseBeside(env, first, -1, first.startSeconds - 30) ?? first.startSeconds - CUT_PRE_ROLL_SECONDS;
  }
  const at = pauseBeside(env, words[k], -1, first.startSeconds);
  if (at === null || at <= first.startSeconds) return null;
  const rate = ENVELOPE_RATE;
  if (opening.fused === "dallin") {
    // What the token holds after the pause must be the opening word alone,
    // no more voice than a word: "al-hajj", "wadhkuru" 0.9-1.6s measured.
    const voice = Math.max(...Array.from({ length: Math.max(1, Math.ceil(((words[k].endSeconds ?? words[k].startSeconds) - words[k].startSeconds) * rate)) },
      (_, i) => env[Math.min(env.length - 1, Math.floor(words[k].startSeconds * rate) + i)]));
    let voiced = 0;
    for (let f = Math.round(at * rate); f < Math.floor(words[k].startSeconds * rate); f++) if (env[f] >= voice - PAUSE_DEPTH_DB) voiced++;
    return voiced / rate <= MAX_FUSED_WORD_SECONDS ? at : null;
  }
  const from = Math.floor(first.startSeconds * rate);
  const to = Math.min(env.length - 1, Math.round(at * rate));
  let voice = -Infinity;
  for (let f = from; f <= to; f++) voice = Math.max(voice, env[f]);
  let voiced = 0;
  for (let f = from; f <= to; f++) if (env[f] >= voice - PAUSE_DEPTH_DB) voiced++;
  return voiced / rate <= MAX_FUSED_AAMEEN_SECONDS ? at : null;
}

/** "Aameen", and the words of its last ayah a transcript drops off the end. */
const FATIHAH_TAIL_WORDS = 6;

/**
 * Of the Al-Fatihahs found in a recording, the ones that are a rakah's
 * opening and so safe to take out unasked (an import's cut,
 * lib/auto-cleanup.ts) or skip (Skip breaks, lib/break-check.ts).
 *
 * The owner, Nov 22 2026: "we don't want to make any mistakes … if you hear
 * it twice, I think that's what would make sense", then "up to you, do hella
 * research". Two or more in one recording is a prayer, so all of them go.
 * One alone goes when the surah follows it (FATIHAH_ALONE_WORDS_AROUND words
 * after): that is a rakah, the Fatihah then the surah. One with nothing of
 * the surah after it — at the very end — stays.
 *
 * Measured Nov 22 2026, by placing every word: none of production's 208
 * measured recordings held a Fatihah inside another surah. Of seven YouTube
 * Taraweeh uploads, one held four (all a rakah's), three held none (trimmed
 * by whoever uploaded them), and three were one rakah each — a single
 * Fatihah, its aameen, then Ta-Ha, An-Nisa or Al-Fath, each checked by
 * transcribing the join. "Twice" alone would have left those three in, and
 * the Ash-Shu'ara Taraweeh too (one Fatihah, between ayat 48 and 49). What
 * made a lone opening Fatihah risky was its edge, not the Fatihah: see
 * MAX_EDGE_WORD_SECONDS, which keeps a fused "aameen Ta-Ha" out of the cut.
 */
export const FATIHAH_ALONE_WORDS_AROUND = 20;

/**
 * The talk trim's cuts, with any edge that lands inside a measured Al-Fatihah
 * moved out to that Fatihah's own edge.
 *
 * The talk trim cuts on whisper's thirty-second windows, and it only ever cuts
 * a recording it has filed as one surah other than Al-Fatihah — so a Fatihah
 * in its lead-in is padding it has already decided to remove, and the only
 * question is where. On an Abualnaja reel of Al-Fatihah then An-Nasr (Nov 23
 * 2026) the window edge fell at 0:40, inside ayah 7, and the track opened on
 * "ghayril maghdubi ... aameen"; measured, the Fatihah ran to 55.57s and An-Nasr
 * began at 55.82. Moving an edge outward can only take more of a Fatihah, never
 * the surah: a cut that doesn't reach into one, or already runs past it, is
 * returned as it was.
 */
export function snapToFatihahs(
  cuts: { startSeconds: number; endSeconds: number }[],
  fatihahs: { startSeconds: number; endSeconds: number }[],
): { startSeconds: number; endSeconds: number }[] {
  const inside = (t: number) => fatihahs.find((f) => t > f.startSeconds && t < f.endSeconds);
  return cuts.map((c) => ({
    startSeconds: inside(c.startSeconds)?.startSeconds ?? c.startSeconds,
    endSeconds: inside(c.endSeconds)?.endSeconds ?? c.endSeconds,
  }));
}

export function rakahFatihahs<T extends { startSeconds: number; endSeconds: number }>(
  fatihahs: T[],
  words: { startSeconds: number; endSeconds?: number }[],
): T[] {
  if (fatihahs.length >= 2) return fatihahs;
  return fatihahs.filter(
    (f) => words.filter((w) => w.startSeconds >= f.endSeconds).length >= FATIHAH_ALONE_WORDS_AROUND,
  );
}

/**
 * Every recitation of Al-Fatihah in a transcript.
 *
 * Deliberately not derived from `findSections`. Segmentation is built to
 * find where one surah gives way to another across a recording, in windows
 * that last minutes — but a Fatihah is under a minute, which is one or two of
 * its coarse windows, so the smoothing pass that (correctly) discards
 * one-window blips discards real Fatihahs with them. Measured on a six-rakah
 * Taraweeh recording: `findSections` surfaced three of the six.
 *
 * Found by placing every word of the transcript in the Qur'an (`placeWords`)
 * and reading off the stretches that landed in Al-Fatihah. Until Nov 2026 this
 * scored each *line* for how much of it Al-Fatihah explained and chained the
 * lines that passed, with a twenty-second floor on the chain. On the
 * thirty-second lines the import actually transcribes in, that found four of
 * the same six — a Fatihah sharing its line with the end of the surah before
 * it scores under the bar, and one that fits inside a single line is under the
 * floor — and it found none in an Ash-Shu'ara recording that has one between
 * ayat 48 and 49. This finds six and one, and says when each begins to the
 * word rather than to the line.
 *
 * **Which** recitations is settled here; **when** is only as good as whisper.
 * Whisper's times are a by-product of decoding and can sit most of a window
 * early: on that recording the fourth Fatihah's end came back at 12:09 where
 * the reciter's pause is at 12:29. A `{ fine: true }` transcript does not
 * help — tried, and the ranges moved by under two seconds, because the
 * per-word onsets drift with the line they are in. Anything that cuts on
 * these should snap to a real pause (`snapCuts`), and a cut that has to be
 * right to the second wants forced alignment, which knows the words now.
 */
export function findFatihahRecitations(
  segments: TranscriptSegment[],
  /**
   * The recording's loudness, dB per 10 ms frame (`loudnessEnvelope`). Given,
   * a measured cut is held off an ayah left unfinished (`pauseBeside`).
   */
  env?: ArrayLike<number> | null,
): { startSeconds: number; endSeconds: number }[] {
  const words = timedWords(segments);
  if (words.length === 0) return [];

  const placed = adoptStrays(words, placeWords(words.map((w) => w.word)));
  const isFatihah = (i: number) => placed[i]?.surah === FATIHAH_SURAH_NUMBER;
  const endOf = (i: number) =>
    i + 1 < words.length
      ? Math.max(words[i].startSeconds, words[i + 1].startSeconds)
      : words[i].lineEndSeconds;

  const fatihah = loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? [];
  const closing = [...(fatihah[fatihah.length - 1]?.words ?? []), AAMEEN];
  const opening = [...(fatihah[0]?.words ?? []), ...(fatihah[1]?.words ?? [])];
  const reads = (i: number, as: string[]) =>
    as.some((w) => wordsMatch(w, words[i].word) || wordsMatch(w, collapseRuns(words[i].word)));

  const found: { startSeconds: number; endSeconds: number }[] = [];
  let i = 0;
  while (i < words.length) {
    if (!isFatihah(i)) {
      i++;
      continue;
    }

    // One recitation: Fatihah words with nothing but short gaps between them,
    // and never running backwards — ayah 2 after ayah 7 is the next rakah.
    let first = i;
    let last = i;
    let drawnTakbirAt: number | null = null;
    let count = 0;
    const ayat = new Set<number>();
    let highest = 0;
    for (let j = i; j < words.length && j - last <= FATIHAH_WORD_GAP; j++) {
      if (!isFatihah(j)) continue;
      const ayah = placed[j]!.ayah;
      if (ayah < highest - 1) break;
      highest = Math.max(highest, ayah);
      ayat.add(ayah);
      last = j;
      count++;
    }
    i = last + 1;
    // Short of the floor only because the Fatihah's opening came out garbled:
    // Ahmed Ali's Night Fourteen placed ayat 6-7 whole (12 words) and left
    // "lillahi rabb", "na'budu" and fused tokens like "واياستعين" unplaced
    // before them, so the run held two ayat and a whole rakah's Fatihah was
    // never cut. The words read back in order (`openingReadBack`) count.
    if (count >= MIN_FATIHAH_WORDS && ayat.size < MIN_FATIHAH_AYAT) {
      const back = openingReadBack(words, placed, first);
      if (back) {
        for (const a of back.ayat) ayat.add(a);
        first = back.first;
        // Read back to a takbir fused on ("كررالحمد"), its "Allahu" goes too.
        // That was the tail of the token before, "اكبرالله" (the previous
        // takbir's "akbar" and this one's "Allahu"), voiced unbroken into
        // "akbar": the cut starts at the last real pause before it.
        const allahu = first - 1;
        if (env && opensTakbir(words[first].word) && allahu >= 0 && placed[allahu] === null &&
            words[allahu].word.endsWith("الله")) {
          drawnTakbirAt = takbirPause(env, words[first], words[allahu].startSeconds);
        }
      }
    }
    if (count < MIN_FATIHAH_WORDS || ayat.size < MIN_FATIHAH_AYAT) continue;

    let startSeconds: number;
    let endSeconds: number;

    if (words[first].endSeconds !== null) {
      // Measured words: the edges are found by where the reciter paused, not
      // by what the words in between are. See `widestPause`.
      if (words[last].endSeconds! - words[first].startSeconds > MAX_FATIHAH_SECONDS) continue;

      // Ayah 7 heard but left unplaced. The matcher drops a passage's tail
      // once it garbles: on a Yusuf Taraweeh (Nov 23 2026) the CTC model
      // wrote "صراط الذين انعمت عليهم ويل البرضو عليه" and a 13.7s "ad-dallin
      // aameen", none of it placed, so the run ended at ayah 6 and the cut
      // left the whole of ayah 7 in. Unplaced words that read as ayah 7's
      // opening, in order, two or more, are the Fatihah's. Two because a
      // surah resuming on "الذين" (Al-Baqarah 3) matches one of them.
      if (placed[last]?.ayah === 6) {
        const seventh = fatihah[6]?.words ?? [];
        let at = 0;
        let matched = 0;
        let end = last;
        // A word the matcher put somewhere else is let through when it is
        // exactly ayah 7's next word: on the same night's Yusuf 22-57 its
        // "الذين" was placed as Yusuf 42 and stopped the run after "صراط".
        const fits = (j: number, k: number) => k < seventh.length && wordsMatch(seventh[k], words[j].word);
        for (
          let j = last + 1;
          j < words.length && at < seventh.length && (placed[j] === null || (matched > 0 && fits(j, at)));
          j++
        ) {
          if (wordsMatch(seventh[at], words[j].word)) at += 1;
          else if (at + 1 < seventh.length && wordsMatch(seventh[at + 1], words[j].word)) at += 2;
          else break;
          matched++;
          end = j;
        }
        if (matched >= 2) {
          last = end;
          i = last + 1;
        }
      }

      // Whether a long unplaced word at either edge may be passed: only where
      // nothing of the surah can be inside it (MAX_EDGE_WORD_SECONDS). Before
      // the Fatihah, the surah's last word heard must end its ayah; after,
      // the surah must resume at the first word of an ayah, having been heard
      // before the Fatihah too — with nothing before, a fused word after it
      // may hold the surah's opening (Ta-Ha, Ar-Rahman 1).
      let p = first - 1;
      while (p >= 0 && (placed[p] === null || placed[p]!.surah === FATIHAH_SURAH_NUMBER)) p--;
      let k = last + 1;
      while (k < words.length && (placed[k] === null || placed[k]!.surah === FATIHAH_SURAH_NUMBER)) k++;
      const before = p >= 0 ? placed[p]! : null;
      const after = k < words.length ? placed[k]! : null;
      const startMayPass = !before || before.lastOfAyah;
      const endMayPass = !after || (!!before && after.firstOfAyah);
      // The surah resumes whole: at the first word of ayah 1, or of the ayah
      // after the last one heard before the Fatihah. Then nothing between the
      // Fatihah and that word can be the surah's, and the cut runs right up
      // to it rather than to the widest pause, which is wrong whenever the
      // aameen is fused into "ad-dallin" and the quiet after it is short.
      // Measured Nov 23 2026 on two Abdullah Abualnaja Taraweeh uploads: an
      // opening Fatihah's 9.1s "ad-dallin aameen" before Al-A'la 1 (barred
      // by MAX_EDGE_WORD_SECONDS, nothing being before), and As-Saffat 24
      // after a 6.9s one whose pauses ran 1.26s before and 0.91s after. Both
      // left the aameen in. Ta-Ha resuming at its ayah 2 is not "whole", so a
      // fused "aameen Ta-Ha" still stays.
      // Only over a few words no matcher placed: a Basmala said before the
      // surah places as Al-Fatihah 1 and must stop it, and a long unplaced run
      // may be recitation that merely transcribed badly.
      const between = words.slice(last + 1, k);
      const resumesWhole =
        !!after &&
        after.firstOfAyah &&
        between.length <= FATIHAH_EDGE_WORDS &&
        placed.slice(last + 1, k).every((p) => p === null) &&
        (after.ayah === 1 ||
          (!!before && before.surah === after.surah && before.ayah >= after.ayah - 1 && before.ayah < after.ayah));
      const opens = widestPause(words, placed, first, -1, startMayPass);
      const closes = resumesWhole ? k - 1 : widestPause(words, placed, last, 1, endMayPass);
      const prevEnd = opens > 0 ? words[opens - 1].endSeconds! : 0;
      startSeconds = Math.min(
        words[opens].startSeconds,
        prevEnd + Math.min((words[opens].startSeconds - prevEnd) / 2, CUT_POST_ROLL_SECONDS),
      );
      endSeconds =
        closes + 1 < words.length
          ? Math.max(
              words[closes].endSeconds!,
              words[closes + 1].startSeconds - CUT_PRE_ROLL_SECONDS,
            )
          : words[closes].lineEndSeconds;
      // The surah's last word heard before the Fatihah doesn't end its ayah,
      // and the word after it opens with the ayah's next word: the rest of
      // the ayah was recited into a token the model fused with the Basmala.
      // The cut starts no earlier than the reciter's first real pause after
      // the surah's word (`pauseBeside`); with no pause in the sound, no cut.
      // The text check is what keeps a stray placement out of it: Youssef
      // Gebril's An-Nahl had the Basmala's "الله" placed as An-Nahl 80's
      // first word, and moving past the next pause left the Basmala and
      // ayah 2 in.
      if (env && before && !before.lastOfAyah && before.nextWord && p + 1 < words.length &&
          opensWith(words[p + 1].word, before.nextWord)) {
        const at = pauseBeside(env, words[p], 1, words[last].endSeconds!);
        if (at === null) continue;
        // And earlier, where the same token also holds the Fatihah's opening:
        // Abualnaja's Al-Baqarah 126-150 (Nov 28 2026) wrote 2:137's
        // "al-'alim" and the Fatihah's "al-hamdu" as one 6.65s token, over the
        // bar, so the cut began after "al-hamdu", at 398.93; he was silent
        // 395.9-397.9. Only when the token ends on the Fatihah word due, the
        // surah's word has voice before the pause (not a pause between two of
        // its words), and no more than a word's voice follows it.
        startSeconds =
          fusedFatihahOpening(env, words, placed, p, first, at) ??
          (ayahEndsInToken(env, words, placed, p, first, last, before, after, at) ? at : Math.max(startSeconds, at));
      }
      // The surah's last word placed and ending its ayah, but its token far
      // longer than a word, right before a Fatihah whose opening nothing
      // measured: the Fatihah began inside it. Abualnaja's Taraweeh night
      // (Nov 28 2026) wrote 2:61's "ya'tadun" as one 10.4s token, 639.37-649.75,
      // holding the Basmala (644-647.5) and "al-hamdu" (649-649.75); "لله"
      // was the Fatihah's first placed word and the cut began at 649.81. The
      // cut starts at the first real pause after half a second of the word.
      // Nothing of the surah can be after that pause: its ayah ended in the
      // token, and the Fatihah follows it.
      if (env && before?.lastOfAyah && p + 1 === first && placed[first]?.surah === FATIHAH_SURAH_NUMBER &&
          fatihahWordIndex(placed[first]!) > 0 &&
          words[p].endSeconds! - words[p].startSeconds > MAX_EDGE_WORD_SECONDS) {
        const said = words[p].startSeconds + MIN_FUSED_TAIL_SECONDS;
        const at = pauseBeside(env, { ...words[p], endSeconds: said }, 1, words[first].startSeconds);
        if (at !== null && at < startSeconds) startSeconds = at;
      }
      // The rakah's takbir and the Fatihah's opening as one token, unplaced,
      // so the cut began at the next word: Qari Ahmed Ali's VRIC Night Eight
      // (Nov 29 2026) wrote "اكبرالحمد" four times, and four cuts started on
      // "lillahi" (or, with "rabbil 'alamin" left unplaced too, on
      // "ar-rahman") with "Allahu akbar al-hamdu" in front. The cut starts at
      // the takbir instead (`takbirOpening`): a takbir is never the surah.
      {
        const takbir = takbirOpening(words, placed, first);
        if (takbir !== null) {
          const prevEnd = takbir > 0 ? words[takbir - 1].endSeconds! : 0;
          const at = prevEnd + Math.min((words[takbir].startSeconds - prevEnd) / 2, CUT_POST_ROLL_SECONDS);
          if (at < startSeconds) startSeconds = at;
        }
      }
      if (drawnTakbirAt !== null && drawnTakbirAt < startSeconds) startSeconds = drawnTakbirAt;
      // And the mirror: the surah resumes after the Fatihah partway into an
      // ayah, so its opening words were said before its first placed word,
      // unmeasured. The cut ends no later than the reciter's last real pause
      // before that word. Gebril's Al-Hajj 55, "wa la yazalu": its "wa la" is
      // in the sound at 6179.3-6180.0 with nothing measured there, the model's
      // one "ولا" being the Fatihah's at 6168.5; the widest pause ended the
      // cut at 6179.77, on the "wa". No text check here, since the words
      // missing are the ones nothing heard; only ever narrower, so a stray
      // placement on this side can only leave some of the Fatihah in.
      // With no pause in the sound, the cut reaches no further than the
      // post-roll past the last word it takes, so nothing unmeasured after
      // that word goes (Abualnaja's Yusuf 12:19, a loud hall never 15 dB
      // down: the cut still ends at 345.75, before the 13.7s token holding
      // "wa ja'at").
      if (env && after && !after.firstOfAyah && !resumesWhole) {
        const at =
          pauseBeside(env, words[k], -1, words[last].endSeconds!) ??
          (words[closes].endSeconds ?? words[closes].startSeconds) + CUT_POST_ROLL_SECONDS;
        endSeconds = Math.min(endSeconds, at);
      }
      // And where the surah resumes at the first word of an ayah, but whole
      // ayat before it were never heard — another surah's ayah 2 after this
      // one's last, or a jump — those ayat may be in the gap, unmeasured: a
      // surah that opens on its letters. Qari Ahmed Ali's Ash-Shura then
      // Az-Zukhruf: the Basmala and "Ha Mim" (43:1) voiced 303.2-310.5, the
      // first placed word 43:2 at 311.0, and no word between for the widest
      // pause to see, so the cut ended at 310.76 with the surah's first ayah
      // in it. Letters are drawn out with breaks between them ("Ha … Mim"), so
      // the last pause before the placed word is no answer either; the
      // reciter's stop after the Fatihah and its aameen is the widest quiet in
      // the sound (2.2s there, against 0.2 inside the letters).
      if (env && after && after.firstOfAyah && !resumesWhole && after.ayah > 1 &&
          !(before && before.surah === after.surah && before.ayah >= after.ayah - 1)) {
        const at =
          widestQuiet(env, words[k], words[last].endSeconds!) ??
          (words[closes].endSeconds ?? words[closes].startSeconds) + CUT_POST_ROLL_SECONDS;
        endSeconds = Math.min(endSeconds, at);
      }
      // An opening Fatihah before an excerpt: nothing of the surah before it,
      // the surah taken up further in. The bar on long tokens keeps a cut in
      // front of a drawn-out "ad-dallin", since with nothing before there is
      // no saying from the words alone what is inside it, and four of
      // Abdullah Abualnaja's single-rakah uploads (Nov 28 2026: Al-Baqarah
      // 153 and 40, Al-Anbiya 42, Al-An'am 139) kept 8-16s of "…ad-dallin,
      // aameen" for it. Where the surah's opening can be read off the words
      // (`excerptOpening`) and everything between is the Fatihah's own
      // ad-dallin, the cut runs to the reciter's last pause before it.
      // The same after a rakah's Fatihah mid-recording, when the surah takes
      // up at the ayah after the last one heard: Ahmed Ali's Al-Baqarah night
      // (VRIC, Nov 28 2026) had "ad-dallin + aameen + al-hajj" as one 21.3s
      // token, then "ashhur" (2:197 from its second word), and the cut
      // stopped at the token's start, leaving 20s of it in.
      if (env && after && (!before || (before.surah === after.surah && before.ayah === after.ayah - 1))) {
        const opening = excerptOpening(words, placed, last, k, after, !!before);
        if (opening) {
          const at = endBeforeOpening(env, words, opening, k);
          if (at !== null) endSeconds = Math.max(endSeconds, at);
        }
      }
      // The surah resumes whole at ayah 1, and the cut runs up to its first
      // placed word; but the reciter says the Basmala first, and the model
      // often writes none of it — fused into a 20s "ad-dallin" token, or not
      // at all. Qari Ahmed Ali's Al-Mulk and Al-Mujadila Taraweeh (Nov 28
      // 2026) lost theirs: voiced 59.2-64.0 and 53.0-57.9, each after
      // silence, cut with the Fatihah. The Basmala is the surah's (ayah 0 in
      // follow-along), so what is voiced after the Fatihah's ending is kept
      // (`keptBeforeOpening`). Only ever narrower.
      if (env && resumesWhole && after && after.ayah === 1 && hasPrependedBasmala(after.surah)) {
        // Where the model began an unplaced "ad-dallin" after the last placed
        // word (Gebril's Al-Hajj: "ولا" placed, "الطار" not): a stretch
        // starting there is the Fatihah's, however long. Its end is no help —
        // Al-Mulk's ran 22.7s, into the Basmala.
        const dallin = words.slice(last + 1, k).filter((w) => readsAsDallin(w.word)).map((w) => w.startSeconds);
        // Nor is a long last placed word's: Ahmed Ali's Al-Isra placed a 20.9s
        // "الضالرح" as Al-Fatihah 7, its end at 55.28 inside a Basmala voiced
        // 52.5-56.4 that nothing else measured. What began with it is the
        // Fatihah's; what follows its first pause is read like the rest.
        const tail = words[last];
        const long = tail.endSeconds! - tail.startSeconds > MAX_EDGE_WORD_SECONDS;
        const kept = keptBeforeOpening(
          env,
          long ? tail.startSeconds : tail.endSeconds!,
          long ? [tail.startSeconds, ...dallin] : dallin,
          words[k],
        );
        if (kept !== null) endSeconds = Math.min(endSeconds, kept);
      }
      if (endSeconds <= startSeconds) continue;
    } else {
      const limit = words[first].startSeconds - FATIHAH_REACH_BACK_SECONDS;
      for (
        let back = 0;
        back < FATIHAH_REACH_BACK_WORDS &&
        first > 0 &&
        placed[first - 1] === null &&
        words[first - 1].startSeconds >= limit &&
        reads(first - 1, opening);
        back++
      ) {
        first--;
      }
      for (
        let forward = 0;
        forward < FATIHAH_TAIL_WORDS &&
        last + 1 < words.length &&
        placed[last + 1] === null &&
        reads(last + 1, closing);
        forward++
      ) {
        last++;
      }
      startSeconds = words[first].startSeconds;
      endSeconds = extendPastAameen(endOf(last), segments);
      // The bound `planCleanup` re-checks on its side, for the reason given
      // there: a "Fatihah" this long has somebody else's recitation in it.
      if (endSeconds - startSeconds > MAX_FATIHAH_SECONDS) continue;
    }
    found.push({ startSeconds, endSeconds });
  }

  return found;
}

/**
 * A Fatihah's own word that the matcher placed in the surah, given back.
 *
 * Found in three production cuts, Nov 28 2026, each leaving some of the
 * Fatihah in: Youssef Gebril's An-Nahl had the Basmala's "الله" placed as
 * An-Nahl 80's first word, his Al-Hajj had "الحمد" placed as Al-Hajj 24's
 * "al-hamid", and his Yunus had ayah 7's second "عليهم" placed as Yunus 10.
 * The walk stops at a placed word, so the cut began after "bismillah" and
 * after "al-hamdu", and on Yunus ended mid ayah 7 with "'alayhim wa la
 * d-dallin" left in — and kept `resumesWhole` from seeing that 10:9 followed
 * 10:8 across it.
 *
 * Taken back only where nothing else is possible: the word is exactly the
 * Fatihah word due next to a placed Fatihah word, within EDGE_PAUSE_SECONDS
 * of it (said as one phrase: 0.04-0.14s in all three), and lone in its surah
 * on the other side. The pause is what protects a surah's last word: a
 * reciter stops after an ayah before the Basmala, and "...al-ghafur
 * ar-raheem" ending a surah is not run into "al-hamdu".
 */
function adoptStrays(words: TimedWord[], placed: (PlacedWord | null)[]): (PlacedWord | null)[] {
  const fatihah = (loadBySurah().get(FATIHAH_SURAH_NUMBER) ?? []).flatMap((a) =>
    a.words.map((word, i, all) => ({ word, ayah: a.ayah, wordOfAyah: i, last: i === all.length - 1 })),
  );
  const at = (p: PlacedWord) => fatihah.findIndex((f) => f.ayah === p.ayah && f.wordOfAyah === p.wordOfAyah);
  const out = [...placed];
  const gap = (a: number, b: number) => words[b].startSeconds - (words[a].endSeconds ?? words[a].startSeconds);
  // In its own surah if a neighbour on the far side is too, an ayah or less away.
  const kin = (i: number, j: number) =>
    j >= 0 && j < words.length && !!out[j] && out[j]!.surah === out[i]!.surah && Math.abs(out[j]!.ayah - out[i]!.ayah) <= 1;
  for (let i = 0; i < words.length; i++) {
    const p = out[i];
    if (!p || p.surah === FATIHAH_SURAH_NUMBER || words[i].endSeconds === null) continue;
    for (const side of [-1, 1] as const) {
      const n = i + side; // the Fatihah word beside it
      const f = n >= 0 && n < words.length ? out[n] : null;
      if (!f || f.surah !== FATIHAH_SURAH_NUMBER || kin(i, i - side)) continue;
      if (gap(Math.min(i, n), Math.max(i, n)) >= EDGE_PAUSE_SECONDS) continue;
      const k = at(f);
      const due = k < 0 ? undefined : fatihah[k - side];
      if (!due || !wordsMatch(due.word, words[i].word)) continue;
      const next = fatihah[k - side + 1];
      out[i] = {
        surah: FATIHAH_SURAH_NUMBER,
        ayah: due.ayah,
        firstOfAyah: due.wordOfAyah === 0,
        lastOfAyah: due.last,
        nextWord: !due.last && next ? next.word : null,
        wordOfAyah: due.wordOfAyah,
      };
      break;
    }
  }
  return out;
}

/**
 * Whether a heard token begins with `expected`, one corpus word: the token's
 * first letters, as many as the shorter has less one, match. A fused token
 * drops a word's last letter or two where the next begins — "المحسني" of
 * "المحسنين", "حق" of "حقا" — so the whole word is not asked for.
 */
function opensWith(token: string, expected: string): boolean {
  const n = Math.max(2, Math.min(token.length, expected.length) - 1);
  return token.length >= n && wordsMatch(token.slice(0, n), expected.slice(0, n));
}

/**
 * Where a cut may begin after `word` (`direction` 1: the surah's last placed
 * word, when the words leave its ayah unfinished) or end before it (-1: the
 * surah's first placed word after a Fatihah, when that resumes mid ayah): in
 * the reciter's nearest real pause on the way to `limit` — EDGE_PAUSE_SECONDS
 * of quiet PAUSE_DEPTH_DB under that word's own voice, as the talk trim's
 * edges are (lib/talk-trim-guard.ts) — leaving the surah the margin a cut
 * leaves it anywhere. Null if the sound never pauses before `limit`.
 *
 * Built for fused words, Nov 28 2026. On Moaz Abied's Yusuf Taraweeh the CTC
 * model wrote Yusuf 22's last word and the Basmala as one 5.75s token,
 * "المحسني" + "رحمان", 632.36-638.11s: under MAX_EDGE_WORD_SECONDS, and the
 * 0.14s before it was the widest gap the walk could see, so the cut began at
 * 632.29 and "al-muhsinin", at full voice (-18 dB) to 634.9, went with the
 * Fatihah. The reciter stopped 635.0-635.9 (-35 to -56 dB) and began the
 * Basmala at 636. An audit of production's auto-cuts found the same on Abdullah
 * Abualnaja's Al-Kahf: "حقا", 18:98's last word, written into the Basmala
 * as "حقرحمان" and *placed* as Al-Fatihah 1, which made it the cut's first
 * word, at 276.79; whisper hears "rabbi haqqa" whole only through 279.3, and
 * the reciter pauses 279.2-280.4. In both the words said the ayah was not
 * finished; only the sound can say where in a fused token it was.
 */
function pauseBeside(
  env: ArrayLike<number>,
  word: TimedWord,
  /** 1: the first pause after the word; -1: the last one before it. */
  direction: 1 | -1,
  limit: number,
): number | null {
  const rate = ENVELOPE_RATE;
  const from = Math.max(0, Math.floor(word.startSeconds * rate));
  const to = Math.min(env.length - 1, Math.ceil((word.endSeconds ?? word.startSeconds) * rate));
  if (to < from) return null;
  const voice = Math.max(...Array.from({ length: to - from + 1 }, (_, i) => env[from + i]));
  // Not lower: a held shadda is a near-silence too. Al-Kahf 98's "ḥaq-qā"
  // held its qaf 0.6s at -30 to -38 dB against a -18 voice, which never
  // stays 15 under for 0.3s; the pause after the word does.
  const quiet = voice - PAUSE_DEPTH_DB;
  const quietAt = (f: number) => f >= 0 && f < env.length && env[f] < quiet;
  const need = Math.round(EDGE_PAUSE_SECONDS * rate);
  const stop = Math.max(0, Math.min(env.length - 1, Math.round(limit * rate)));
  let run = 0;
  for (let f = direction > 0 ? to : from; direction > 0 ? f <= stop : f >= stop; f += direction) {
    run = quietAt(f) ? run + 1 : 0;
    if (run < need) continue;
    // The pause, from its side nearer the surah to wherever the quiet ends.
    const near = f - direction * (need - 1);
    let far = f;
    while (quietAt(far + direction)) far += direction;
    const length = (Math.abs(far - near) + 1) / rate;
    return direction > 0
      ? near / rate + Math.min(length / 2, CUT_POST_ROLL_SECONDS)
      : (near + 1) / rate - Math.min(length / 2, CUT_PRE_ROLL_SECONDS);
  }
  return null;
}

/**
 * Where a cut may end before `word` (the surah's first placed word after a
 * Fatihah) when whole ayat before it may have been said unmeasured: at the
 * end of the widest stretch of real quiet — PAUSE_DEPTH_DB under that word's
 * own voice — between `from` (the Fatihah's last word) and the word, less the
 * margin a cut leaves the surah. Null if no stretch is EDGE_PAUSE_SECONDS long.
 */
function widestQuiet(env: ArrayLike<number>, word: TimedWord, from: number): number | null {
  const rate = ENVELOPE_RATE;
  const wFrom = Math.max(0, Math.floor(word.startSeconds * rate));
  const wTo = Math.min(env.length - 1, Math.ceil((word.endSeconds ?? word.startSeconds) * rate));
  if (wTo < wFrom) return null;
  const voice = Math.max(...Array.from({ length: wTo - wFrom + 1 }, (_, i) => env[wFrom + i]));
  const quiet = voice - PAUSE_DEPTH_DB;
  const start = Math.max(0, Math.round(from * rate));
  let best: { near: number; far: number } | null = null;
  let runStart = -1;
  for (let f = start; f <= wFrom; f++) {
    if (f < wFrom && env[f] < quiet) {
      if (runStart < 0) runStart = f;
      continue;
    }
    if (runStart >= 0 && (!best || f - runStart > best.far - best.near)) best = { near: runStart, far: f };
    runStart = -1;
  }
  if (!best || (best.far - best.near) / rate < EDGE_PAUSE_SECONDS) return null;
  const length = (best.far - best.near) / rate;
  return best.far / rate - Math.min(length / 2, CUT_PRE_ROLL_SECONDS);
}

/**
 * Which word a measured Fatihah's cut should begin at (`direction` -1) or end
 * after (`direction` 1): the far side of the widest pause among the few
 * unplaced words next to it.
 *
 * Between a Fatihah's last placed word and the surah's first there is nearly
 * always something no matcher places — "wa la d-daaaalleen" drawn out past
 * recognition, the congregation's aameen, and then, just as unplaceable, the
 * surah's own opening: "alif laam meem", or the "ya" of "ya bani Isra'il".
 * Telling those apart by what they say was tried first and cut the "ya" off
 * Al-Baqarah 40 while leaving a nine-second "aameen" in elsewhere, because a
 * garbled aameen and a short real word look the same as text.
 *
 * They do not look the same in time. The reciter stops after the Fatihah and
 * its aameen and only then begins the surah, so the longest pause in that
 * stretch is the boundary: measured on seven real ones it was 2.6 to 10.7
 * seconds, against 1.3 to 2.2 for the pause before an aameen. Whatever is on
 * the Fatihah's side of it goes; whatever is on the surah's side stays, placed
 * or not.
 *
 * When the widest pause is the wrong one — an aameen that came later than
 * the surah did — the cut stops short and leaves the aameen in. That is the
 * direction it is allowed to be wrong in.
 */
function widestPause(
  words: TimedWord[],
  placed: ({ surah: number; ayah: number } | null)[],
  from: number,
  direction: 1 | -1,
  /** Whether an unplaced word over MAX_EDGE_WORD_SECONDS may be passed. */
  mayPassLong = true,
): number {
  let edge = from;
  let widest = -1;
  let i = from;

  for (let taken = 0; taken <= FATIHAH_EDGE_WORDS; taken++) {
    const next = i + direction;
    if (next < 0 || next >= words.length) {
      // Nothing beyond: the recording itself is the boundary.
      return direction === 1 ? i : i;
    }
    const pause =
      direction === 1
        ? words[next].startSeconds - words[i].endSeconds!
        : words[i].startSeconds - words[next].endSeconds!;
    if (pause > widest) {
      widest = pause;
      edge = i;
    }
    // A placed neighbour is the surah itself; nothing past it is in question.
    if (placed[next] !== null) break;
    // Nor past an unplaced "word" too long to be an aameen, unless the
    // caller knows nothing of the surah is missing there (MAX_EDGE_WORD_SECONDS).
    if (!mayPassLong && (words[next].endSeconds ?? words[next].startSeconds) - words[next].startSeconds > MAX_EDGE_WORD_SECONDS) break;
    i = next;
  }

  return edge;
}

/**
 * How much better the filed surah must explain a stretch before its label is
 * overruled, and how well it must explain it at all.
 *
 * The Qur'an tells the same narratives in several surahs in nearly the same
 * words, so a passage of one is routinely named as another: on a 24-minute
 * Al-Baqarah Taraweeh recording, 2:31-35 came back as "Sad 74" and 2:37-39 as
 * "Al-Hijr 50", both being the Adam and Iblis story. Measured, by how much of
 * each stretch's own words the two surahs explain:
 *
 *                                   cov(label)   cov(Al-Baqarah)   ratio
 *   "Sad 74", really 2:31-35           0.145          0.699         4.8
 *   "Al-Hijr 50", really 2:37-39       0.135          0.486         3.6
 *   real Sad 71-85, verbatim           1.000          0.404         0.40
 *   real Al-Hijr 26-44, verbatim       1.000          0.449         0.45
 *   real Ar-Rahman 1-20, verbatim      1.000          0.221         0.22
 *
 * Al-Baqarah is the longest surah and explains 0.40-0.45 of a genuinely
 * different one purely by size and shared story, which is the bias this has to
 * clear — and it does, by a factor of eight between the two groups. 1.5 sits in
 * the middle of an empty band running from 0.45 to 3.6.
 *
 * The coverage floor is the second half of the guard: a ratio on its own would
 * happily promote takbir or sujood dhikr, where *neither* surah explains much
 * and the ratio is noise. 0.45 admits the weaker real case at 0.486 and sits
 * well under the 0.68-0.72 that genuine recitation of the filed surah scores.
 */
const REATTRIBUTE_RATIO = 1.5;
const REATTRIBUTE_MIN_COVERAGE = 0.45;

/**
 * Re-reads sections named as other surahs that sit *inside* a reading of one.
 *
 * A recording of one surah comes back as that surah in fragments with strangers
 * in between — "Al-Baqarah 1-14, 17-24, then Sad, then Al-Hijr, then Al-Baqarah
 * 41-53" — and every one of those strangers was Al-Baqarah. Left alone, the
 * fragments never group, so a continuous reading of 1-53 is labelled 41-53 and
 * the rest is filed as somebody else's surah.
 *
 * Only stretches enclosed by the filed surah on both sides are considered, which
 * is the structural argument rather than a statistical one: a rakah's portion
 * follows Al-Fatihah, so a genuine second surah appears at the start of a rakah
 * and not marooned in the middle of another surah's reading. Al-Fatihah itself
 * is never touched — it opens every rakah, and re-reading it as the surah would
 * put the one thing the cleanup exists to remove back into the recitation.
 *
 * Labels only. Nothing here decides what audio is kept: `planSurahOnly` never
 * cuts on an "other surah" label either way, precisely because of what this
 * measured.
 */
export function reattributeInterludes(
  segments: TranscriptSegment[],
  sections: SurahSection[],
  durationSeconds: number,
): SurahSection[] {
  const filed = dominantSurah(sections, durationSeconds);
  if (filed === null) return sections;

  const wordsOf = (section: SurahSection): string[] =>
    arabicWords(
      segments
        .filter(
          (g) =>
            g.startSeconds >= section.startSeconds - 1e-6 &&
            g.endSeconds <= (section.endSeconds ?? durationSeconds) + 1e-6,
        )
        .map((g) => g.text)
        .join(" "),
    );

  const out = [...sections];
  const isFiled = (s: SurahSection) => s.surahNumber === filed;
  const isFatihah = (s: SurahSection) => s.surahNumber === FATIHAH_SURAH_NUMBER;

  for (let i = 0; i < out.length; i++) {
    const section = out[i];
    if (isFiled(section) || isFatihah(section)) continue;

    // Enclosed by the filed surah — Al-Fatihah and other candidates in the same
    // run don't break the enclosure, since a rakah boundary is exactly where one
    // of these sits.
    const before = out.slice(0, i).filter((s) => !isFatihah(s));
    const after = out.slice(i + 1).filter((s) => !isFatihah(s));
    if (!before.some(isFiled) || !after.some(isFiled)) continue;

    const words = wordsOf(section);
    if (words.length === 0) continue;

    const covFiled = surahCoverage(words, filed);
    const covLabel = surahCoverage(words, section.surahNumber);
    if (covFiled < REATTRIBUTE_MIN_COVERAGE) continue;
    if (covFiled < covLabel * REATTRIBUTE_RATIO) continue;

    const span = ayahSpan(words, filed);
    out[i] = {
      ...section,
      surahNumber: filed,
      surahName: surahName(filed) ?? section.surahName,
      ayahStart: span.ayahStart,
      ayahEnd: span.ayahEnd,
      // The stretch is only as trusted as the reading that overruled its label.
      confidence: Math.min(section.confidence, covFiled),
    };
  }

  return out;
}

/** The surah holding the most of the recording, ignoring Al-Fatihah. */
function dominantSurah(
  sections: SurahSection[],
  durationSeconds: number,
): number | null {
  const seconds = new Map<number, number>();

  for (const s of sections) {
    if (s.surahNumber === FATIHAH_SURAH_NUMBER) continue;
    const span = (s.endSeconds ?? durationSeconds) - s.startSeconds;
    seconds.set(s.surahNumber, (seconds.get(s.surahNumber) ?? 0) + span);
  }

  let best: number | null = null;
  for (const [surah, total] of seconds) {
    if (best === null || total > (seconds.get(best) ?? 0)) best = surah;
  }
  return best;
}

/**
 * Ayat that may be missing between one rakah's portion and the next before the
 * two stop counting as one continuous reading.
 *
 * Demanding the *exact* next ayah is what left a continuous Al-Baqarah 1-53
 * reported as five separate pieces, and the form offering a picker over one
 * surah. The reading is continuous; the transcript is not. Measured on that
 * recording, the gaps between consecutive portions were 2 ayat (15-16), 6
 * (25-30), 1 (36) and 3 (38-40) — whisper losing stretches of mujawwad, not the
 * imam skipping them.
 *
 * 8 clears the worst of those with room, and stays far short of the distance
 * that would join two genuinely separate excerpts of one surah into a range
 * spanning both. It only ever widens a range within a surah already identified,
 * never names one.
 */
const MAX_CONTINUATION_GAP = 8;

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
      // Forward of where this surah left off, give or take the ayat the
      // transcript lost, and never backwards past the start of the group.
      section.ayahStart > (pending.ayahStart ?? 0) &&
      section.ayahStart <= pending.ayahEnd + MAX_CONTINUATION_GAP + 1;

    if (continues && pending) {
      pending.sections.push(section);
      // A rakah that begins by repeating what the last one ended on doesn't
      // shorten the group — the reading still reaches wherever it reaches.
      pending.ayahEnd = Math.max(pending.ayahEnd ?? 0, section.ayahEnd ?? 0);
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
