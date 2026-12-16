/**
 * An ayah only partly recited at the start or end of a clip, and the cut that
 * takes it off.
 *
 * The owner, Dec 1 2026, on an Instagram reel of Abdullah Abualnaja filed as
 * Al-Baqarah 26-27: "the follow along on this is so bad. also we can't
 * accept recitations that start in the middle of the ayah". The reel opens on
 * the last five words of 2:26 ("wa ma yudillu bihi illa al-fasiqin") and then
 * recites 2:27 whole. Alignment assumed it opened on 2:26, so all of that
 * ayah was lit for 18 seconds over five of its words, and 2:27 came in late.
 * Asked how to handle it, the owner picked: trim the partial ayah off, keep
 * the whole ones, and refuse a clip with no whole ayah left.
 *
 * Read from measured words (CTC, `wordsForCheck`), never whisper's: what is
 * cut must be where it was said. Two shapes, both met on that reel's family:
 *  - the partial ayah's words are **placed** (the matcher found "word 9 of
 *    2:26" first): its ayah is the partial one;
 *  - they are **unplaced** ahead of an ayah's first word, because the matcher
 *    starts a run on an ayah's opening: they must then read as the *tail* of
 *    the ayah before (or, at the end, the *head* of the ayah after) — the
 *    reel's "وما يضل به الا الفاسطين" against 2:26's last five words.
 * Anything else ahead of the recitation (an isti'adha, a Basmala, talk) reads
 * as neither and is left alone.
 *
 * Pure; `lib/trim-partial-ayat.ts` measures, gates and saves.
 */
import { arabicWords, similarity } from "@/lib/arabic";
import type { CheckWord } from "@/lib/cut-check";
import { ENVELOPE_RATE } from "@/lib/audio-onset";
import { BASMALA_WORDS, hasPrependedBasmala, loadBySurah } from "@/lib/quran-corpus";

/** What makes a placed word the recitation, not a stray: this many of its surah's words within this long (cut-check's bar). */
const RUN_WORDS = 3;
const RUN_SECONDS = 10;
/**
 * How alike unplaced tokens must read to the words they stand for. The reel's
 * fragment reads 0.95 against 2:26's tail ("الفاسطين" for "الفاسقين"); 0.7 is
 * the bar the cut gate already holds a heard join to (`HEARD_SIMILARITY`).
 */
const SPELLED_SIMILARITY = 0.7;
/**
 * A fragment is read only from two words and ten letters: the first screen
 * read a lone "الحكيم" as the end of 31:9, and two letters spell anything.
 */
const MIN_FRAGMENT_LETTERS = 10;
const MIN_FRAGMENT_WORDS = 2;
/**
 * Unplaced tokens belong to one stretch of recitation while the gaps between
 * them stay under this. The reel's fragment has a 2.1s breath inside it
 * ("bihi … illa"); a reciter's pause between ayat is rarely longer than this.
 */
const FRAGMENT_GAP_SECONDS = 3;
/**
 * A placed word that isn't its ayah's first may still open a whole ayah
 * whose first words the measurer missed (`cut-check`'s `grade` met the same).
 * Voice before it worth this share of the missing letters says they were
 * said; under the lower share they weren't. Between is left alone.
 */
const SAID_SHARE = 0.85;
const NOT_SAID_SHARE = 0.4;

export type PartialEdge = {
  /** The ayah only partly recited. */
  ayah: number;
  /** The cut, in original seconds. */
  startSeconds: number;
  endSeconds: number;
  /** The first (head) or last (tail) whole ayah kept. */
  keptAyah: number;
  /** For the log and the audit: what was read where. */
  detail: string;
};

export type PartialAyat = {
  surah: number;
  head: PartialEdge | null;
  tail: PartialEdge | null;
  /** Where the words couldn't settle it: nothing is cut there. */
  unsure: string[];
  /** A partial ayah with no whole one beside it: the clip holds no whole ayah. */
  noWholeAyah: boolean;
};

/**
 * The ayah's own words. This edition writes the Basmala into ayah 1 of every
 * surah but Al-Fatihah and At-Tawbah, so the first library screen (Dec 1 2026)
 * read "bismillah… qul ya ayyuhal-kafirun" as the last words of 109:1 and an
 * As-Saffat opening on the formula as starting inside 37:1 — which would have
 * cut 37:1 away. The formula is its own utterance, never part of an ayah here.
 */
function ayahWords(surah: number, ayah: number): string[] {
  const words = loadBySurah().get(surah)?.[ayah - 1]?.words ?? [];
  return ayah === 1 && hasPrependedBasmala(surah) ? words.slice(BASMALA_WORDS) : words;
}

type OwnWord = CheckWord & { formula: boolean };

/** A placed word as a word of its ayah's own text; one placed in a prepended Basmala is the formula. */
function ownWord(w: CheckWord): OwnWord {
  const p = w.placed;
  if (!p || p.ayah !== 1 || !hasPrependedBasmala(p.surah)) return { ...w, formula: false };
  const own = p.wordOfAyah - BASMALA_WORDS;
  if (own < 0) return { ...w, placed: null, formula: true };
  return { ...w, formula: false, placed: { ...p, wordOfAyah: own, firstOfAyah: own === 0 } };
}

function ayahCount(surah: number): number {
  return loadBySurah().get(surah)?.length ?? 0;
}

const letters = (ws: string[]) => ws.reduce((n, w) => n + w.length, 0);

/**
 * The quietest moment between two times, for a cut's edge: the low point of
 * the envelope, or the middle where there is none to read. A reciter running
 * one ayah into the next leaves no pause, and the low point is then the
 * nearest thing to the seam.
 */
export function quietestBetween(env: ArrayLike<number> | null, from: number, to: number): number {
  if (to <= from) return (from + to) / 2;
  if (!env) return (from + to) / 2;
  const a = Math.max(0, Math.floor(from * ENVELOPE_RATE));
  const b = Math.min(env.length - 1, Math.ceil(to * ENVELOPE_RATE));
  if (b <= a) return (from + to) / 2;
  let best = a;
  for (let k = a; k <= b; k++) if (env[k] < env[best]) best = k;
  return best / ENVELOPE_RATE;
}

/**
 * The longest run of `want` (consecutive corpus words) that `tokens` spell,
 * read as one string; 0 when none reach the bar. `fromEnd`: runs ending on
 * `want`'s last word (an ayah's tail), else starting on its first (a head).
 */
function spelledRun(tokens: string[], want: string[], fromEnd: boolean): number {
  const got = tokens.join("");
  if (got.length < MIN_FRAGMENT_LETTERS || tokens.length < MIN_FRAGMENT_WORDS) return 0;
  let best = 0;
  let bestSim = 0;
  for (let k = 1; k <= want.length; k++) {
    const run = fromEnd ? want.slice(want.length - k) : want.slice(0, k);
    const s = similarity(got, run.join(""));
    if (s >= SPELLED_SIMILARITY && s > bestSim) {
      best = k;
      bestSim = s;
    }
  }
  return best;
}

/** Seconds of voice per letter over the placed words: the median, so held notes don't set it. */
function pace(words: CheckWord[]): number | null {
  const xs = words
    .filter((w) => w.placed && w.text.length >= 3 && w.endSeconds > w.startSeconds)
    .map((w) => (w.endSeconds - w.startSeconds) / w.text.length)
    .sort((a, b) => a - b);
  return xs.length >= 5 ? xs[Math.floor(xs.length / 2)] : null;
}

/** Unplaced tokens running up to `live[i]`, back to a long gap or a placed word. */
function fragmentBefore(live: OwnWord[], i: number): OwnWord[] {
  const fragment: OwnWord[] = [];
  for (let k = i - 1, at = live[i].startSeconds; k >= 0; k--) {
    const w = live[k];
    if (w.placed || w.formula || at - w.endSeconds > FRAGMENT_GAP_SECONDS) break;
    fragment.unshift(w);
    at = w.startSeconds;
  }
  return fragment;
}

/**
 * Letters of `missing` (an ayah's opening words the measurer didn't place)
 * heard ahead of `at`: all of them where the unplaced tokens there spell
 * them, else what those tokens hold or the voice in front of `at` at the
 * recording's pace, whichever is more. Compared with SAID_SHARE and
 * NOT_SAID_SHARE by the callers.
 */
function lettersHeardBefore(
  fragment: CheckWord[],
  at: number,
  missing: string[],
  env: ArrayLike<number> | null,
  secPerLetter: number | null,
): number {
  const need = letters(missing);
  const spelled = spelledRun(fragment.map((w) => w.text), missing, true);
  const voiced = secPerLetter && env
    ? voicedSeconds(env, Math.max(0, at - need * secPerLetter * 2), at) / secPerLetter
    : 0;
  return spelled === missing.length ? need : Math.max(letters(fragment.map((w) => w.text)), voiced);
}

/**
 * The partial ayat at either end of a clip filed under `surah`. `words` is
 * the whole recording measured and placed, in original seconds; `kept(t)`
 * says whether `t` is heard now (an existing edit); `env` is its loudness.
 */
export function findPartialAyat(
  words: CheckWord[],
  surah: number,
  env: ArrayLike<number> | null,
  kept: (t: number) => boolean,
): PartialAyat {
  const out: PartialAyat = { surah, head: null, tail: null, unsure: [], noWholeAyah: false };
  const live = words.filter((w) => kept(w.startSeconds)).map(ownWord);
  const ours = (w: CheckWord) => !!w.placed && w.placed.surah === surah;
  const times = live.filter(ours).map((w) => w.startSeconds);
  const inRun = (w: CheckWord) =>
    times.filter((t) => Math.abs(t - w.startSeconds) <= RUN_SECONDS).length >= RUN_WORDS;
  const firstI = live.findIndex((w) => ours(w) && inRun(w));
  let lastI = -1;
  for (let i = live.length - 1; i >= 0; i--) if (ours(live[i]) && inRun(live[i])) { lastI = i; break; }
  if (firstI < 0 || lastI < 0) return out;
  const secPerLetter = pace(live);

  // ---- The head.
  const F = live[firstI];
  const fp = F.placed!;
  const fragment = fragmentBefore(live, firstI);

  if (fp.firstOfAyah) {
    // A whole ayah opens the recitation. Unplaced words before it are a
    // problem only if they are the end of the ayah before.
    if (fp.ayah > 1 && fragment.length) {
      const prev = ayahWords(surah, fp.ayah - 1);
      const k = spelledRun(fragment.map((w) => w.text), prev, true);
      if (k > 0 && k < prev.length) {
        const from = fragment[fragment.length - 1].endSeconds;
        out.head = {
          ayah: fp.ayah - 1,
          startSeconds: 0,
          endSeconds: quietestBetween(env, Math.min(from, F.startSeconds), F.startSeconds),
          keptAyah: fp.ayah,
          detail: `opens on the last ${k} of ${prev.length} words of ${surah}:${fp.ayah - 1} (unplaced "${fragment.map((w) => w.text).join(" ")}")`,
        };
      } else if (k === prev.length) {
        out.unsure.push(`opens on what reads as all of ${surah}:${fp.ayah - 1}, unplaced`);
      }
    }
  } else {
    // The recitation opens inside an ayah — or the measurer missed its first
    // words. Letters heard before it, as unplaced tokens or as voice, say which.
    const all = ayahWords(surah, fp.ayah);
    const missing = all.slice(0, fp.wordOfAyah);
    const need = letters(missing);
    const heard = lettersHeardBefore(fragment, F.startSeconds, missing, env, secPerLetter);
    if (heard >= need * SAID_SHARE) {
      // Said, just not placed: a whole ayah.
    } else if (heard >= need * NOT_SAID_SHARE) {
      out.unsure.push(`opens at ${surah}:${fp.ayah} word ${fp.wordOfAyah + 1}, ${Math.round((heard / need) * 100)}% of the words before it heard`);
    } else {
      // Cut to the first word that opens the next ayah, in the recitation.
      const next = live.slice(firstI + 1).find((w) => ours(w) && w.placed!.firstOfAyah && w.placed!.ayah === fp.ayah + 1);
      if (!next) {
        out.unsure.push(`opens at ${surah}:${fp.ayah} word ${fp.wordOfAyah + 1} and no whole ayah follows`);
        out.noWholeAyah = true;
      } else {
        const ni = live.indexOf(next);
        const prevEnd = live[ni - 1]?.endSeconds ?? next.startSeconds;
        out.head = {
          ayah: fp.ayah,
          startSeconds: 0,
          endSeconds: quietestBetween(env, Math.min(prevEnd, next.startSeconds), next.startSeconds),
          keptAyah: fp.ayah + 1,
          detail: `opens at ${surah}:${fp.ayah} word ${fp.wordOfAyah + 1} of ${all.length}`,
        };
      }
    }
  }

  // ---- The tail, the head's mirror.
  const L = live[lastI];
  const lp = L.placed!;
  const after = live.slice(lastI + 1);
  const trailing: CheckWord[] = [];
  for (let i = 0, at = L.endSeconds; i < after.length; i++) {
    const w = after[i];
    if (w.placed || w.formula || w.startSeconds - at > FRAGMENT_GAP_SECONDS) break;
    trailing.push(w);
    at = w.endSeconds;
  }
  const end = live[live.length - 1].endSeconds;

  if (lp.lastOfAyah) {
    if (lp.ayah < ayahCount(surah) && trailing.length) {
      const nextWs = ayahWords(surah, lp.ayah + 1);
      const k = spelledRun(trailing.map((w) => w.text), nextWs, false);
      if (k > 0 && k < nextWs.length) {
        out.tail = {
          ayah: lp.ayah + 1,
          startSeconds: quietestBetween(env, L.endSeconds, Math.max(L.endSeconds, trailing[0].startSeconds)),
          endSeconds: Infinity,
          keptAyah: lp.ayah,
          detail: `ends on the first ${k} of ${nextWs.length} words of ${surah}:${lp.ayah + 1} (unplaced "${trailing.map((w) => w.text).join(" ")}")`,
        };
      } else if (k === nextWs.length) {
        out.unsure.push(`ends on what reads as all of ${surah}:${lp.ayah + 1}, unplaced`);
      } else if (env && cutOffOpening(trailing, nextWs, env) === "nearlyWhole") {
        out.unsure.push(`ends on most of ${surah}:${lp.ayah + 1} at full voice, unplaced`);
      } else if (env && cutOffOpening(trailing, nextWs, env) === "cutOff") {
        out.tail = {
          ayah: lp.ayah + 1,
          startSeconds: cutOffSeam(env, L.endSeconds, trailing[0].startSeconds),
          endSeconds: Infinity,
          keptAyah: lp.ayah,
          detail: `ends cut off ${trailing.map((w) => w.text).join(" ")}… into ${surah}:${lp.ayah + 1}, at full voice`,
        };
      }
    }
  } else {
    const all = ayahWords(surah, lp.ayah);
    const missing = all.slice(lp.wordOfAyah + 1);
    const need = letters(missing);
    const spelled = spelledRun(trailing.map((w) => w.text), missing, false);
    const voiced = secPerLetter && env
      ? voicedSeconds(env, L.endSeconds, Math.min(L.endSeconds + need * secPerLetter * 2, env.length / ENVELOPE_RATE)) / secPerLetter
      : 0;
    const heard = spelled === missing.length ? need : Math.max(letters(trailing.map((w) => w.text)), voiced);
    if (heard >= need * SAID_SHARE) {
      // Said, not placed.
    } else if (heard >= need * NOT_SAID_SHARE) {
      out.unsure.push(`ends at ${surah}:${lp.ayah} word ${lp.wordOfAyah + 1}, ${Math.round((heard / need) * 100)}% of the words after it heard`);
    } else {
      let prevI = -1;
      for (let i = lastI - 1; i >= 0; i--) {
        const w = live[i];
        if (ours(w) && w.placed!.lastOfAyah && w.placed!.ayah === lp.ayah - 1) { prevI = i; break; }
      }
      if (prevI < 0) {
        out.unsure.push(`ends at ${surah}:${lp.ayah} word ${lp.wordOfAyah + 1} and no whole ayah precedes it`);
        out.noWholeAyah = true;
      } else {
        const P = live[prevI];
        const nextStart = live[prevI + 1]?.startSeconds ?? end;
        out.tail = {
          ayah: lp.ayah,
          startSeconds: quietestBetween(env, P.endSeconds, Math.max(P.endSeconds, nextStart)),
          endSeconds: Infinity,
          keptAyah: lp.ayah - 1,
          detail: `ends at ${surah}:${lp.ayah} word ${lp.wordOfAyah + 1} of ${all.length}`,
        };
      }
    }
  }
  if (out.head && out.tail && out.head.keptAyah > out.tail.keptAyah) out.noWholeAyah = true;
  return out;
}

/**
 * A recording its source cut off mid-word. Ahmad's TikTok of An-Nazi'at
 * (Dec 16 2026), filed 79:20-33, ends 1.1s into 79:34: one token, "فاذاج",
 * running into the file's last frame at full voice. Five letters is under
 * the fragment bar (two letters spell anything), so it stayed, and the clip
 * ended on half a word of the next ayah. What tells it apart is the sound:
 * the file ends while the voice is still up, so the token is the *start* of
 * something, and it is read only against the same number of letters at the
 * start of the next ayah. A word that ends in quiet, or that isn't that
 * ayah's opening (a "sadaqa Allah" cut short, which is kept), stays.
 */
const CUT_OFF_MIN_LETTERS = 4;
/** The token reaches this close to the file's end (An-Nazi'at's: 0.19s). */
const CUT_OFF_END_SECONDS = 0.6;
/** And the voice is up over this much of the file's last quarter second (An-Nazi'at's: all of it). */
const CUT_OFF_VOICED_SECONDS = 0.15;

/**
 * Past this share of the next ayah's letters the token may be that ayah said
 * whole and heard a letter short (the 13:7 / 109:1 shape of Dec 1): left
 * alone and noted, never cut. The share `heardWhole` starts comparing at.
 */
const CUT_OFF_MAX_SHARE = 0.7;

function cutOffOpening(trailing: CheckWord[], next: string[], env: ArrayLike<number>): "cutOff" | "nearlyWhole" | null {
  if (!trailing.length) return null;
  const fileEnd = env.length / ENVELOPE_RATE;
  if (fileEnd - trailing[trailing.length - 1].endSeconds > CUT_OFF_END_SECONDS) return null;
  if (voicedSeconds(env, fileEnd - 0.25, fileEnd) < CUT_OFF_VOICED_SECONDS) return null;
  const got = trailing.map((w) => w.text).join("");
  const want = next.join("");
  if (got.length < CUT_OFF_MIN_LETTERS) return null;
  if (similarity(got, want.slice(0, got.length)) < SPELLED_SIMILARITY) return null;
  return got.length >= want.length * CUT_OFF_MAX_SHARE ? "nearlyWhole" : "cutOff";
}

/**
 * Where a cut-off tail's cut starts. Where the reciter paused, at the pause.
 * Where they ran on, at the next word's first measured frame, less a frame
 * or two: An-Nazi'at's "wa li-an'amikum fa-idha" has no pause, and the
 * envelope's low point (52.07s) was inside the hum of "-kum", which the
 * spectrum shows running to 52.36 (low band only, no hiss) before the "f"
 * of "fa" at 52.38; CTC put "fa" at 52.44. A cut late by the width of an "f"
 * is not heard; one early by 0.3s takes the last sound of an ayah.
 */
const RUN_ON_LEAD_SECONDS = 0.05;
function cutOffSeam(env: ArrayLike<number>, lastEnd: number, nextStart: number): number {
  const q = quietestBetween(env, lastEnd, Math.max(lastEnd, nextStart));
  const v = env[Math.round(q * ENVELOPE_RATE)] ?? 0;
  if (v <= voiceLevel(env) - 20) return q;
  return Math.max(lastEnd, nextStart - RUN_ON_LEAD_SECONDS);
}

/** The voice's level: the loudest tenth of the envelope. */
function voiceLevel(env: ArrayLike<number>): number {
  const all = Array.from({ length: env.length }, (_, k) => env[k]).sort((x, y) => x - y);
  return all[Math.floor(all.length * 0.9)] ?? -100;
}

/** Seconds within a stretch where the voice is up: within 20 dB of the loudest tenth. */
function voicedSeconds(env: ArrayLike<number>, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from * ENVELOPE_RATE));
  const b = Math.min(env.length, Math.ceil(to * ENVELOPE_RATE));
  if (b <= a) return 0;
  const voice = voiceLevel(env);
  let n = 0;
  for (let k = a; k < b; k++) if (env[k] > voice - 20) n++;
  return n / ENVELOPE_RATE;
}

/**
 * Whether a transcript of the audio a cut would take holds all of `ayah` — in
 * which case the ayah was recited whole and the measured words missed some
 * of it. The first library dry-run (Dec 1 2026) would have cut the whole of
 * 13:7, which the CTC model gave only nine of fifteen words, and a whole
 * 109:1 it heard as "ايها الكافرو"; whisper heard both whole. Read as the
 * best-matching stretch of the transcript against the ayah's own text, as
 * one string: whisper splits and joins words its own way ("يا ايها" for
 * "ياايها").
 */
export const WHOLE_HEARD_SIMILARITY = 0.75;

export function heardWhole(transcript: string, surah: number, ayah: number): { whole: boolean; similarity: number } {
  const want = ayahWords(surah, ayah).join("");
  const heard = arabicWords(transcript);
  let best = 0;
  if (want.length) {
    for (let i = 0; i < heard.length; i++) {
      let joined = "";
      for (let j = i; j < heard.length; j++) {
        joined += heard[j];
        if (joined.length > want.length * 1.3) break;
        if (joined.length >= want.length * 0.7) best = Math.max(best, similarity(joined, want));
      }
    }
  }
  return { whole: best >= WHOLE_HEARD_SIMILARITY, similarity: best };
}

/**
 * Whether `ayah` was recited whole inside the kept audio, read from measured
 * words: the ayah before it ends inside, its own last word is placed and
 * heard before the kept audio stops, and any opening words the measurer
 * didn't place were said (SAID_SHARE of their letters heard in front of its
 * first placed word, the head rule of `findPartialAyat`).
 *
 * For an ayah whisper never wrote down at the end of a clip (alignTrack's
 * closing ayah). Ahmad's An-Nazi'at, filed 79:20-33 (Dec 16 2026): whisper
 * heard 79:33 as "فسعل لكم ولأن آمكم", split its last word in two and never
 * placed it, so the timeline stopped at 32 over three seconds of a whole
 * ayah. The CTC words place "لكم" and "ولأنعامكم" (last of the ayah, ending
 * 52.04, the kept audio to 52.39) with "فسعى" where "متاعا" was said. Either
 * end in doubt is not whole: a wrong label is worse than none.
 */
export function recitedWhole(
  words: CheckWord[],
  surah: number,
  ayah: number,
  env: ArrayLike<number> | null,
  kept: (t: number) => boolean,
): { whole: boolean; detail: string; startSeconds?: number } {
  const live = words.filter((w) => kept(w.startSeconds)).map(ownWord);
  const isOf = (w: OwnWord, a: number) => !!w.placed && w.placed.surah === surah && w.placed.ayah === a;
  const mine = live.flatMap((w, i) => (isOf(w, ayah) ? [i] : []));
  if (!mine.length) return { whole: false, detail: `no word of ${surah}:${ayah} placed` };
  const firstI = mine[0];
  const last = live[mine[mine.length - 1]];
  if (!last.placed!.lastOfAyah) return { whole: false, detail: `${surah}:${ayah}'s last word isn't placed` };
  // Its last sound, not only its first, must be inside what is heard.
  if (!kept(last.endSeconds - 0.01)) return { whole: false, detail: `${surah}:${ayah}'s last word runs past the kept audio` };
  if (ayah > 1) {
    const prevEnds = live.slice(0, firstI).some((w) => isOf(w, ayah - 1) && w.placed!.lastOfAyah);
    if (!prevEnds) return { whole: false, detail: `${surah}:${ayah - 1} isn't heard ending before it` };
  }
  const F = live[firstI];
  const missing = ayahWords(surah, ayah).slice(0, F.placed!.wordOfAyah);
  const fragment = missing.length ? fragmentBefore(live, firstI) : [];
  if (missing.length) {
    const need = letters(missing);
    const heard = lettersHeardBefore(fragment, F.startSeconds, missing, env, pace(live));
    if (heard < need * SAID_SHARE) {
      return { whole: false, detail: `${Math.round((heard / need) * 100)}% of ${surah}:${ayah}'s first ${missing.length} word(s) heard` };
    }
  }
  return {
    whole: true,
    detail: `${surah}:${ayah} placed through its last word${missing.length ? `, its first ${missing.length} said unplaced` : ""}`,
    // Where it was first heard: a seed for forced alignment, which measures.
    startSeconds: fragment[0]?.startSeconds ?? F.startSeconds,
  };
}
