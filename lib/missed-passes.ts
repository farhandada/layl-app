/**
 * An ayah the reciter said again that the timeline doesn't show.
 *
 * The aligner keeps a reciter who goes back as passes (lib/ayah-align.ts),
 * but only once eight words inside the ayat gone back over have matched
 * (`REPEAT_CONFIRM_WORDS`), which a single short ayah said twice never
 * reaches. So the second saying stays out of the timeline and shows as a gap:
 * dark while the reciter recites. Measured Nov 2026: Maher Al Meaqli's 114
 * forced timelines hold 97 stretches of 5s or more like that, the worst about
 * 6% of a recording.
 *
 * This looks in each such gap for the words the CTC model heard there
 * (lib/break-check.ts measures the whole recording) and reads them against
 * the ayat round it, in order. What it finds is only a **candidate**: a second
 * model, whisper's general model on the same seconds, has to name the same
 * ayah before it is stored (`confirmsPass`). A wrong ayah lit is worse than
 * the dark it replaces.
 *
 * Pure, for `pnpm test:missed-passes`.
 */
import { arabicWords, wordsMatch } from "@/lib/arabic";

type Range = { startSeconds: number; endSeconds: number };
export type HeardWord = Range & { text: string };
export type TimedAyah = Range & { ayah: number };

/** A gap shorter than this is a breath or a mujawwad pause, not room for an ayah. */
export const PASS_GAP_SECONDS = 4;

/**
 * The fewest of an ayah's words heard, in order, for it to be named. Three,
 * not two: two words in order turn up across neighbouring ayat by chance in
 * a surah that repeats its phrasing.
 */
const MIN_PASS_WORDS = 3;

/** And at least this share of the ayah's words (of three letters or more). */
const PASS_SHARE = 0.6;

/** Whisper must agree on at least this share of them. */
const CONFIRM_SHARE = 0.5;

/** Heard words that match nothing, after the first match, that end the reading. */
const MAX_UNMATCHED_RUN = 4;

/** How far ahead in the ayah's text a heard word may land: a dropped word or two. */
const LOOKAHEAD_WORDS = 3;

/** Ayat back from the gap's earlier neighbour that are read against it. */
const BACK_AYAT = 3;

/** Normalised, and long enough to say something: "من" matches everything. */
function tokens(text: string): string[] {
  return arabicWords(text).filter((w) => w.length >= 3);
}

/**
 * How many of `ayah`'s words `heard` holds in order, starting at `from`.
 * `first`/`last` are indices into `heard`.
 */
function readInOrder(
  heard: string[],
  from: number,
  ayah: string[],
): { matched: number; first: number; last: number } {
  let j = 0;
  let matched = 0;
  let first = -1;
  let last = -1;
  let unmatched = 0;
  for (let i = from; i < heard.length && j < ayah.length; i++) {
    let hit = -1;
    for (let k = j; k < Math.min(ayah.length, j + LOOKAHEAD_WORDS); k++) {
      if (wordsMatch(ayah[k], heard[i])) {
        hit = k;
        break;
      }
    }
    if (hit === -1) {
      if (first === -1) continue;
      if (++unmatched >= MAX_UNMATCHED_RUN) break;
      continue;
    }
    if (first === -1) first = i;
    last = i;
    matched++;
    unmatched = 0;
    j = hit + 1;
  }
  return { matched, first, last };
}

const needed = (ayah: string[], share: number) => Math.max(MIN_PASS_WORDS, Math.ceil(ayah.length * share));

/**
 * Candidate passes in the gaps of `timings`: stretches of PASS_GAP_SECONDS or
 * more that no ayah covers and no confirmed break claims, where the words
 * heard read as one of the ayat near the gap.
 *
 * `text` is each ayah's words (lib/read-along.ts, `ayahWords`). An ayah is
 * named only when no other nearby ayah reads as well — Ar-Rahman's refrain is
 * the same words in 31 ayat, and a tie is no answer.
 */
export function passCandidates(
  words: HeardWord[],
  timings: TimedAyah[],
  text: Map<number, string[]>,
  breaks: Range[],
  audioSeconds: number,
): TimedAyah[] {
  const sorted = [...timings].sort((a, b) => a.startSeconds - b.startSeconds);
  if (sorted.length === 0) return [];
  const ayahTokens = new Map([...text].map(([n, w]) => [n, w.filter((x) => x.length >= 3)]));

  const gaps: (Range & { lo: number; hi: number })[] = [];
  for (let i = 1; i <= sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    // Past the last ayah too: a reciter who closes on the last ayah twice.
    const start = Math.max(...sorted.slice(0, i).map((t) => t.endSeconds));
    const end = next ? next.startSeconds : audioSeconds;
    if (end - start < PASS_GAP_SECONDS) continue;
    const near = next ? [prev.ayah, next.ayah] : [prev.ayah];
    gaps.push({
      startSeconds: start,
      endSeconds: end,
      lo: Math.max(1, Math.min(...near) - BACK_AYAT),
      hi: next ? Math.max(...near) + 1 : prev.ayah,
    });
  }

  const out: TimedAyah[] = [];
  for (const gap of gaps) {
    const inside = words.filter((w) => {
      const t = (w.startSeconds + w.endSeconds) / 2;
      return (
        t >= gap.startSeconds &&
        t < gap.endSeconds &&
        !breaks.some((b) => t >= b.startSeconds && t < b.endSeconds)
      );
    });
    const heard = inside.map((w) => tokens(w.text)[0] ?? "");
    for (let at = 0; at < heard.length; ) {
      let best: { ayah: number; matched: number; first: number; last: number; score: number } | null = null;
      let tied = false;
      for (let n = gap.lo; n <= gap.hi; n++) {
        const ayah = ayahTokens.get(n);
        if (!ayah?.length) continue;
        const r = readInOrder(heard, at, ayah);
        if (r.matched < needed(ayah, PASS_SHARE)) continue;
        const score = r.matched / ayah.length;
        if (!best || score > best.score + 1e-9) {
          best = { ayah: n, ...r, score };
          tied = false;
        } else if (Math.abs(score - best.score) < 1e-9 && r.first === best.first) {
          tied = true;
        }
      }
      if (!best || tied) {
        at++;
        continue;
      }
      out.push({
        ayah: best.ayah,
        startSeconds: inside[best.first].startSeconds,
        endSeconds: Math.min(gap.endSeconds, inside[best.last].endSeconds),
      });
      at = best.last + 1;
    }
  }
  return out;
}

/**
 * Whether a second transcript of a candidate's own seconds names the same
 * ayah: enough of its words, in order, and no other ayah near it named better.
 */
export function confirmsPass(
  transcript: string,
  pass: TimedAyah,
  text: Map<number, string[]>,
): boolean {
  const heard = tokens(transcript);
  const own = (text.get(pass.ayah) ?? []).filter((x) => x.length >= 3);
  if (own.length === 0) return false;
  const mine = readInOrder(heard, 0, own);
  if (mine.matched < needed(own, CONFIRM_SHARE)) return false;
  for (let n = Math.max(1, pass.ayah - BACK_AYAT - 1); n <= pass.ayah + BACK_AYAT + 1; n++) {
    if (n === pass.ayah) continue;
    const other = (text.get(n) ?? []).filter((x) => x.length >= 3);
    if (other.length === 0) continue;
    if (readInOrder(heard, 0, other).matched / other.length > mine.matched / own.length) return false;
  }
  return true;
}

/**
 * A pass this close to the same ayah's own entry is that entry, timed short,
 * and not a second recitation.
 */
export const ADJOIN_SECONDS = 1.5;

/**
 * The timeline with its confirmed passes in it, in the order they were heard.
 *
 * A pass that runs straight into (or out of) the same ayah's entry extends
 * it rather than standing beside it. Found on the first local run, Nov 22
 * 2026: on Abualnaja's six-rakah Al-Baqarah the "pass" was ayah 11's own
 * opening, said once from 291.1s, where the stored start is 298.1 — the late
 * start after an Al-Fatihah that CLAUDE.md describes for this recording. Both
 * models heard "وإذا قيل لهم لا تفسدوا في الأرض" in the dark seven seconds.
 * As two entries it would be shown as the ayah recited twice.
 */
export function withPasses<T extends TimedAyah & { confidence: number }>(
  timings: T[],
  passes: TimedAyah[] | null,
): T[] {
  if (!passes?.length) return timings;
  const out = timings.map((t) => ({ ...t }));
  for (const p of passes) {
    const own = out.find(
      (t) =>
        t.ayah === p.ayah &&
        p.startSeconds <= t.endSeconds + ADJOIN_SECONDS &&
        p.endSeconds >= t.startSeconds - ADJOIN_SECONDS,
    );
    if (own) {
      own.startSeconds = Math.min(own.startSeconds, p.startSeconds);
      own.endSeconds = Math.max(own.endSeconds, p.endSeconds);
      own.confidence = 1;
    } else {
      out.push({ ...p, confidence: 1 } as T);
    }
  }
  return out.sort((a, b) => a.startSeconds - b.startSeconds || a.ayah - b.ayah);
}
