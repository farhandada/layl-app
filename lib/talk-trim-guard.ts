/**
 * The talk trim's cuts, held back off anything that may be the recitation.
 *
 * `planTalkTrim` reads whisper's transcript, and whisper's times sit up to a
 * window from the truth — the reason its Fatihah ranges are never cut unasked.
 * Its hold-back (EDGE_DROPOUT_SECONDS) was meant to cover that, and on Nov 23
 * 2026 it didn't: a YouTube Al-Qalam by Youssef Gebril came in with 0:00-0:10
 * cut as talk, and those ten seconds were the Basmala and the held "نٓ" of
 * ayah 1. The owner heard it start at "wal qalami" — the surah's first word
 * gone, which is not an annoyance but the one thing this app must not do.
 *
 * So a talk cut is now made the way a Fatihah cut is: on measured times
 * (`measureWords`, the CTC model) or not at all, and it can only ever come
 * out *smaller* than whisper planned, never larger:
 *
 * - **Never past the surah's first measured word**, nor before its last.
 * - **Never past what leads into it.** Walking back from the first word of the
 *   surah: a Basmala, an isti'adha, a rakah's Al-Fatihah and its aameen, and
 *   anything the model could not place at all — the muqatta'at among them,
 *   which it cannot place (lib/align-track.ts) and which the word list drops
 *   outright when they are one letter. Unplaced words chain only across short
 *   breaths (UNPLACED_CHAIN_SECONDS); an opener carries over a longer pause
 *   (OPENER_CHAIN_SECONDS), as a reciter takes one before the surah.
 * - **A recording that starts at the surah's beginning keeps its front** unless
 *   that walk passed an opener. Ayah 1 is preceded by a Basmala or a
 *   Fatihah; when neither was measured, the model missed something, and what
 *   it missed is the opening.
 * - **Every edge lands in a real pause in the sound** (`quietEdge`), so a held
 *   letter the model wrote nothing for still keeps the cut away from it.
 *
 * Leaving a greeting in is the price, and the direction this codebase always
 * chooses: padding left in is an annoyance; recitation cut out is not.
 */
import { arabicWords } from "@/lib/arabic";
import { placeWords } from "@/lib/detect-ayah";
import { ENVELOPE_RATE, PAUSE_DEPTH_DB } from "@/lib/audio-onset";
import { FATIHAH_SURAH_NUMBER } from "@/lib/surahs";

type Range = { startSeconds: number; endSeconds: number };
export type GuardWord = { text: string; startSeconds: number; endSeconds: number };

/** Surahs whose first ayah is (or opens with) the disjoined letters. */
export const MUQATTAAT_SURAHS = new Set([
  2, 3, 7, 10, 11, 12, 13, 14, 15, 19, 20, 26, 27, 28, 29, 30, 31, 32, 36, 38, 40, 41, 42, 43, 44, 45, 46, 50, 68,
]);

/**
 * Longest breath an unplaced word may sit from the next and still be counted
 * part of what follows. Between the words of one phrase a reciter's gaps
 * measure well under a second; talk before a recitation usually ends on a
 * longer one. A greeting run straight into the recitation is kept — see above.
 */
export const UNPLACED_CHAIN_SECONDS = 3;

/**
 * Longest pause between an opener (Basmala, isti'adha, a Fatihah's aameen)
 * and what it opens. The pause before a surah after a Fatihah measured
 * 2.6-10.7s on the six-rakah recording (lib/detect-boundaries.ts).
 */
export const OPENER_CHAIN_SECONDS = 12;

/** Shortest quiet that counts as a pause to cut in: one breath. */
export const EDGE_PAUSE_SECONDS = 0.3;

/** Shortest cut worth keeping, as planTalkTrim's own MIN_TRIM_SECONDS. */
const MIN_CUT_SECONDS = 2;

const BASMALA = ["بسم", "الله", "الرحمن", "الرحيم"];
const ISTIADHA = ["اعوذ", "بالله", "الشيطان", "الرجيم"];
/** Aameen as the model writes it: آمين, امين, and cut short to آمن (Al-A'la, Abualnaja). */
const AAMEEN = /^ا?ا?مي?ن$/;

/**
 * A measured word as a formula's word: the same, or its front. The model cuts
 * a held word short — Youssef Gebril's Basmala came back "بسم الله الرح", the
 * rest of the formula and the "نٓ" after it written as nothing.
 */
function sameWord(token: string, word: string): boolean {
  return token === word || (token.length >= 3 && word.startsWith(token));
}

/**
 * The words (by index) that spell at least three of `formula`'s words in
 * order, starting at `from` and looking at most five words on; null if not.
 * Only the words that matched are returned, so talk just before a Basmala is
 * never taken for part of it.
 */
function formulaAt(words: GuardWord[], from: number, formula: string[]): number[] | null {
  let i = 0;
  const hit: number[] = [];
  for (let w = from; w < Math.min(words.length, from + 5) && i < formula.length; w++) {
    for (const t of arabicWords(words[w].text)) {
      if (sameWord(t, formula[i])) {
        hit.push(w);
        i++;
      } else if (i + 1 < formula.length && sameWord(t, formula[i + 1])) {
        hit.push(w);
        i += 2;
      }
    }
    // A formula's words come one after another; a stray word ends it.
    if (hit.length === 0) return null;
  }
  return hit.length >= 3 ? [...new Set(hit)] : null;
}

type Read = {
  word: GuardWord;
  /** Placed in the filed surah. */
  own: boolean;
  /** The ayah it was placed at, when own. */
  ayah: number | null;
  /** Part of something that opens a surah: Basmala, isti'adha, Fatihah, aameen. */
  opener: boolean;
  /** Placed somewhere other than the surah or an opener. */
  elsewhere: boolean;
};

/** Each measured word, read for what it is. */
export function readWords(words: GuardWord[], surahNumber: number): Read[] {
  const tokens: { token: string; index: number }[] = [];
  words.forEach((w, index) => {
    for (const token of arabicWords(w.text)) tokens.push({ token, index });
  });
  const placed = placeWords(tokens.map((t) => t.token));

  const reads: Read[] = words.map((word) => ({ word, own: false, ayah: null, opener: false, elsewhere: false }));
  tokens.forEach(({ index }, k) => {
    const p = placed[k];
    if (!p) return;
    if (p.surah === surahNumber) {
      reads[index].own = true;
      reads[index].ayah = reads[index].ayah ?? p.ayah;
    } else if (p.surah === FATIHAH_SURAH_NUMBER) {
      reads[index].opener = true;
    } else {
      reads[index].elsewhere = true;
    }
  });

  // The formulas, by their own words: the Basmala is placed as Al-Fatihah 1
  // or not at all, and the isti'adha is not Qur'an.
  for (let i = 0; i < words.length; i++) {
    const hit = formulaAt(words, i, BASMALA) ?? formulaAt(words, i, ISTIADHA);
    for (const j of hit ?? []) {
      if (!reads[j].own) {
        reads[j].opener = true;
        reads[j].elsewhere = false;
      }
    }
    if (arabicWords(words[i].text).some((t) => AAMEEN.test(t))) {
      reads[i].opener = true;
      reads[i].elsewhere = false;
    }
  }
  for (const r of reads) if (r.own) r.elsewhere = false;
  return reads;
}

/**
 * The earliest point the recitation may be said to begin: the first word of
 * the surah, walked back over what leads into it. Null when there's no word of
 * the surah at all, or it starts at the beginning and nothing confirmed the
 * opening — in both cases the front is left alone.
 */
export function protectedStart(reads: Read[], surahNumber: number): number | null {
  const first = reads.findIndex((r) => r.own);
  if (first === -1) return null;

  let from = first;
  let sawOpener = false;
  for (let i = first - 1; i >= 0; i--) {
    const r = reads[i];
    if (r.elsewhere) break;
    const gap = reads[from].word.startSeconds - r.word.endSeconds;
    const limit = r.opener ? OPENER_CHAIN_SECONDS : UNPLACED_CHAIN_SECONDS;
    if (gap > limit) break;
    from = i;
    sawOpener ||= r.opener;
  }

  const firstAyah = reads[first].ayah ?? 1;
  const fromTheTop = firstAyah === 1 || (MUQATTAAT_SURAHS.has(surahNumber) && firstAyah <= 2);
  // At-Tawbah is the one surah with no Basmala to look for.
  if (fromTheTop && !sawOpener && surahNumber !== 9) return null;
  return reads[from].word.startSeconds;
}

/** The latest point the recitation may be said to end. */
export function protectedEnd(reads: Read[]): number | null {
  let last = -1;
  for (let i = reads.length - 1; i >= 0; i--) {
    if (reads[i].own) {
      last = i;
      break;
    }
  }
  if (last === -1) return null;
  let to = last;
  for (let i = last + 1; i < reads.length; i++) {
    const r = reads[i];
    if (r.elsewhere || r.opener) break;
    if (r.word.startSeconds - reads[to].word.endSeconds > UNPLACED_CHAIN_SECONDS) break;
    to = i;
  }
  return reads[to].word.endSeconds;
}

/**
 * A point in a pause on the near side of `at`: walking from `at` towards
 * `towards`, the first stretch of EDGE_PAUSE_SECONDS that sits PAUSE_DEPTH_DB
 * under the voice just past `at`. Returns where in that pause to cut (its side
 * nearer `at`, less a margin), or `towards` when the sound never pauses.
 */
export function quietEdge(env: ArrayLike<number>, at: number, towards: number): number {
  const rate = ENVELOPE_RATE;
  const dir = towards < at ? -1 : 1;
  const f0 = Math.round(at * rate);
  // The voice level just inside the recitation, on the side away from the cut.
  let voice = -Infinity;
  for (let k = f0; k !== f0 - dir * rate && k >= 0 && k < env.length; k -= dir) voice = Math.max(voice, env[k]);
  if (!Number.isFinite(voice)) return towards;
  const quiet = voice - PAUSE_DEPTH_DB;
  const need = Math.round(EDGE_PAUSE_SECONDS * rate);
  const stop = Math.round(towards * rate);
  let run = 0;
  for (let k = f0; dir < 0 ? k >= Math.max(0, stop) : k <= Math.min(env.length - 1, stop); k += dir) {
    run = env[k] < quiet ? run + 1 : 0;
    if (run >= need) {
      // The pause's edge nearer the recitation, held a breath off it.
      const edge = k - dir * (need - 1);
      return (edge + dir * Math.round(0.1 * rate)) / rate;
    }
  }
  return towards;
}

/**
 * `cuts` (head and tail talk cuts, in original offsets) shrunk off anything
 * that may be the recitation, or dropped. `words` are the measured words of
 * the whole recording; `env` its loudness envelope (lib/audio-onset.ts).
 */
export function guardTalkCuts({
  cuts,
  words,
  env,
  surahNumber,
  durationSeconds,
}: {
  cuts: Range[];
  words: GuardWord[];
  env: ArrayLike<number>;
  surahNumber: number;
  durationSeconds: number;
}): Range[] {
  if (cuts.length === 0) return [];
  const reads = readWords(words, surahNumber);
  const start = protectedStart(reads, surahNumber);
  const end = protectedEnd(reads);
  const out: Range[] = [];
  for (const c of cuts) {
    const isHead = c.startSeconds <= 0.5;
    const isTail = c.endSeconds >= durationSeconds - 0.5;
    if (isHead && !isTail) {
      if (start === null) continue;
      const edge = Math.min(c.endSeconds, quietEdge(env, start, 0));
      if (edge >= MIN_CUT_SECONDS) out.push({ startSeconds: 0, endSeconds: edge });
    } else if (isTail && !isHead) {
      if (end === null) continue;
      const edge = Math.max(c.startSeconds, quietEdge(env, end, durationSeconds));
      if (durationSeconds - edge >= MIN_CUT_SECONDS) out.push({ startSeconds: edge, endSeconds: c.endSeconds });
    }
    // Anything else is not a talk cut this was written for: not made unasked.
  }
  return out;
}

/**
 * A range whisper arrived at, widened to the ayat the measured words heard.
 *
 * The same Al-Qalam (Nov 23 2026) was filed as ayat 6-52: whisper's first
 * window held the Basmala, a six-count "نٓ" and ayat 1-5, and came back too
 * mangled to place, while the CTC model wrote "والقلم وما يسطرون" plainly.
 * The label is not cosmetic: alignment floors at `ayahStart`
 * (lib/align-track.ts), so ayat 1-5 would never have lit up either.
 *
 * Only ever **wider**. A measured word can be misplaced on its own (two in
 * the library's Fatihah cuts were, as As-Saffat 23 and Yusuf 42), so an edge
 * moves only across a chain of ayat each with a measured word in it — one
 * ayah's gap stepped over, for a word the model dropped — never to a lone word
 * further off. Narrowing is left to a person: the CTC model writes nothing
 * for a word it can't read, so an ayah it missed is not an ayah that wasn't
 * recited.
 */
export function widenToMeasured({
  ayahStart,
  ayahEnd,
  ayahCount,
  words,
  surahNumber,
}: {
  ayahStart: number | null;
  ayahEnd: number | null;
  ayahCount: number;
  /** Measured words of what is kept, in time order. */
  words: GuardWord[];
  surahNumber: number;
}): { ayahStart: number | null; ayahEnd: number | null } {
  const heard = new Set<number>();
  for (const r of readWords(words, surahNumber)) if (r.own && r.ayah) heard.add(r.ayah);
  if (heard.size === 0) return { ayahStart, ayahEnd };

  let start = ayahStart ?? 1;
  let end = ayahEnd ?? ayahCount;
  // Only from an edge that was itself heard: a range that doesn't touch what
  // was measured is not one this can vouch for extending.
  if (heard.has(start) || heard.has(start + 1)) {
    while (start > 1 && (heard.has(start - 1) || (start > 2 && heard.has(start - 2)))) {
      start -= heard.has(start - 1) ? 1 : 2;
    }
  }
  if (heard.has(end) || heard.has(end - 1)) {
    while (end < ayahCount && (heard.has(end + 1) || (end + 2 <= ayahCount && heard.has(end + 2)))) {
      end += heard.has(end + 1) ? 1 : 2;
    }
  }
  if (start === 1 && end === ayahCount) return { ayahStart: null, ayahEnd: null };
  return { ayahStart: start, ayahEnd: end };
}
