/**
 * Word by word: when each word of an ayah starts, as the phone plays it.
 *
 * Measured at home by scripts/word_times.py and kept inside `ayahTimings`
 * (`words`, stamped `wordsCheck`), keyed by the ayah start each was measured
 * against. Only ayat whose words passed its three checks are stored at all;
 * the rest light whole, as before. A wrong word lit is a wrong label, so
 * every rule here refuses rather than guesses: an ayah whose start has moved
 * since (re-aligned), whose words don't match the text's count, or that an
 * edit cut through, gets no words.
 *
 * Pure: no corpus, no DB. `pnpm test:word-light`.
 */

/** Bumped when what the measurer means by a passing ayah changes. */
export const WORDS_VERSION = 1;

/**
 * One passing ayah, as stored: original offsets, starts only. `order`, where
 * the reciter went back inside the ayah, says which word (index into the
 * text) each start is: Maher's Ar-Rahman 33 goes from "wal-ard" back to "in
 * istata'tum", so its 16 words have 24 starts. Absent, start i is word i.
 */
export type MeasuredAyahWords = { ayah: number; at: number; starts: number[]; order?: number[] };

/** Word starts for one ayah as served: `order` only where the reciter went back. */
export type AyahWords = { starts: number[]; order?: number[] };

/**
 * The stored words, or null where nobody has measured (or under an older
 * measurer: unknown is not lit word by word).
 */
export function parseWords(raw: unknown): MeasuredAyahWords[] | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (row.wordsCheck !== WORDS_VERSION || !Array.isArray(row.words)) return null;
  const out: MeasuredAyahWords[] = [];
  for (const w of row.words as Record<string, unknown>[]) {
    const ayah = Number(w?.ayah);
    const at = Number(w?.at);
    const starts = Array.isArray(w?.starts) ? (w.starts as unknown[]).map(Number) : [];
    if (!Number.isInteger(ayah) || ayah < 0 || !Number.isFinite(at) || starts.length === 0) continue;
    if (!starts.every((s, i) => Number.isFinite(s) && (i === 0 || s > starts[i - 1]))) continue;
    if (w.order === undefined) {
      out.push({ ayah, at, starts });
      continue;
    }
    const order = Array.isArray(w.order) ? (w.order as unknown[]).map(Number) : [];
    if (order.length !== starts.length || !order.every((k) => Number.isInteger(k) && k >= 0)) continue;
    out.push({ ayah, at, starts, order });
  }
  return out;
}

/**
 * An ayah lit word by word in part (the owner, Dec 14 2026: "if an ayah has
 * most of it lit but some not, thats fine"; unproven words "light
 * together"). `starts[i]` lights the words from `first[i]` up to the word
 * before `first[i + 1]` (the last, to the ayah's end): one word where it
 * was proven, several where the words between two proven starts were not.
 * Every start is a proven word's, or the ayah's own: the light never
 * changes on a guess. Text order only, and never an ayah all of whose
 * words passed (that is `MeasuredAyahWords`). Kept apart from `words` so
 * Discover, which offers only passages lit all the way, never counts one.
 */
export type MeasuredAyahGroups = {
  ayah: number;
  at: number;
  starts: number[];
  first: number[];
  /**
   * Nothing of this ayah was proven: its words lit at the alignment's own
   * starts, unchecked. The owner's call (Dec 14 2026, "The last 0.4%": best
   * guess there, so every ayah moves), and the one place a word is lit on
   * a guess. Marked so it can be counted, and dropped the day it is proven.
   */
  guess?: true;
};

/** Groups for one ayah as served. */
export type AyahGroups = { starts: number[]; first: number[] };

/** The stored groups; none where nobody measured, or under another measurer. */
export function parseWordGroups(raw: unknown): MeasuredAyahGroups[] {
  if (!raw || typeof raw !== "object") return [];
  const row = raw as Record<string, unknown>;
  if (row.wordsCheck !== WORDS_VERSION || !Array.isArray(row.wordGroups)) return [];
  const out: MeasuredAyahGroups[] = [];
  for (const w of row.wordGroups as Record<string, unknown>[]) {
    const ayah = Number(w?.ayah);
    const at = Number(w?.at);
    const starts = Array.isArray(w?.starts) ? (w.starts as unknown[]).map(Number) : [];
    const first = Array.isArray(w?.first) ? (w.first as unknown[]).map(Number) : [];
    if (!Number.isInteger(ayah) || ayah < 0 || !Number.isFinite(at)) continue;
    // One group is the ayah lit whole: nothing to store.
    if (starts.length < 2 || first.length !== starts.length || first[0] !== 0) continue;
    if (!starts.every((s, i) => Number.isFinite(s) && (i === 0 || s > starts[i - 1]))) continue;
    if (!first.every((k, i) => Number.isInteger(k) && (i === 0 || k > first[i - 1]))) continue;
    out.push({ ayah, at, starts, first, ...(w.guess === true ? { guess: true as const } : {}) });
  }
  return out;
}

/** The groups for one timing (original offsets), or null: as `wordsFor`. */
export function groupsFor(
  measured: MeasuredAyahGroups[],
  timing: { ayah: number; startSeconds: number },
  wordCount: number,
): AyahGroups | null {
  const hit = measured.find((m) => m.ayah === timing.ayah && Math.abs(m.at - timing.startSeconds) <= SAME_START_SECONDS);
  if (!hit || hit.first[hit.first.length - 1] >= wordCount) return null;
  return { starts: hit.starts, first: hit.first };
}

/** The words (indices into the text) group `i` lights: first and last. */
export function groupWords(first: number[], i: number, wordCount: number): [number, number] {
  return [first[i], (i + 1 < first.length ? first[i + 1] : wordCount) - 1];
}

/**
 * How far a stored start may sit from the one a word list was measured
 * against and still be that recitation of the ayah. Copied, not measured,
 * so anything beyond rounding means the ayah was re-timed after its words.
 */
const SAME_START_SECONDS = 0.01;

/**
 * The words for one timing (original offsets), or null. With an `order`,
 * every word of the text must be in it and each step must go on to the next
 * word or back: a skip forward would be a word lit that was never said.
 */
export function wordsFor(
  measured: MeasuredAyahWords[] | null,
  timing: { ayah: number; startSeconds: number },
  wordCount: number,
): AyahWords | null {
  if (!measured) return null;
  const hit = measured.find((m) => m.ayah === timing.ayah && Math.abs(m.at - timing.startSeconds) <= SAME_START_SECONDS);
  if (!hit) return null;
  if (!hit.order) return hit.starts.length === wordCount ? { starts: hit.starts } : null;
  const { order } = hit;
  const steps = order.every((k, i) => k < wordCount && (i === 0 ? k === 0 : k === order[i - 1] + 1 || k <= order[i - 1]));
  if (!steps || order[order.length - 1] !== wordCount - 1 || new Set(order).size !== wordCount) return null;
  return { starts: hit.starts, order };
}

/** Which word of the text is lit at start `i`. */
export function wordAt(words: AyahWords, i: number): number {
  return words.order ? words.order[i] : i;
}

/**
 * Word starts moved into edited time, or null if an edit cut through them.
 * An edit keeps stretches whole, so inside one kept stretch every gap
 * between words survives exactly; a gap that shrank means a cut fell
 * between two words, and lighting across it would be lighting a join.
 */
export function startsInEditedTime(starts: number[], toEdited: ((t: number) => number) | null): number[] | null {
  if (!toEdited) return starts.slice();
  const moved = starts.map(toEdited);
  for (let i = 1; i < starts.length; i++) {
    if (Math.abs(moved[i] - moved[0] - (starts[i] - starts[0])) > 0.02) return null;
  }
  return moved;
}

/**
 * Served a beat early, as ayah starts are (`leadStarts`, lib/track-ayat.ts):
 * a CTC start is where a letter peaks, 30-80ms after the sound begins, and
 * the light arriving after the voice reads as late. Never earlier than the
 * ayah's own served start, and each word still after the one before.
 */
export function leadWordStarts(starts: number[], ayahStart: number, lead: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < starts.length; i++) {
    const floor = i === 0 ? ayahStart : out[i - 1] + 0.05;
    // To the millisecond: past that is float noise on the wire.
    out.push(Math.round(Math.max(floor, starts[i] - lead) * 1000) / 1000);
  }
  return out;
}

/** Which word is being said at `t`: the last one started, or -1 before the first. */
export function wordIndexAt(starts: number[], t: number): number {
  let n = 0;
  while (n < starts.length && starts[n] <= t) n++;
  return n - 1;
}
