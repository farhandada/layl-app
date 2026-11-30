/**
 * The rest of a rakah's break: rukuh, sujood, the takbirs and the salam.
 *
 * A Taraweeh night cut down to its surahs (`rakahFatihahs`) still holds, before
 * each Fatihah, the minute or two the imam spends bowing and prostrating — a
 * takbir, "sami'a Allahu liman hamidah", near silence, another takbir. Ahmed
 * Ali's VRIC nights kept ten minutes and more of it a night. This extends each
 * Fatihah cut back over it, from just after the rakah's last word of the
 * surah, and cuts the tail after the last rakah the same way.
 *
 * Built from the owner's verdicts on real joins, Nov 29 2026, one rule each:
 *  - the edge is where the sound has really **died** (20 dB under the voice
 *    for 0.2s, on an envelope smoothed over 0.15s), or the low point just
 *    before a new sound rises 6 dB — "yarshudun" was followed straight on by a
 *    takbir, and the first long pause came after it ("the allahu akbar at 4");
 *    at 10 dB under, Abualnaja's held "al-ghaffar" of 39:5 was cut off;
 *  - it is anchored on the last **spoken** token before the pause that isn't
 *    dhikr, since the surah's real last word may be unplaced ("al-hisab"), and
 *    "sami'a" can be placed as a word of Al-Baqarah 181;
 *  - a last token longer than its word carries the takbir fused on
 *    ("يشركونل"), and is split at its deepest dip near the word's share;
 *  - nothing is cut where the stretch is more than 45% voiced, holds 4s of
 *    voice at full level, or is heard to hold the surah: Saba 34:14 slurred
 *    past placing, which no rule above saw.
 * Every cut it makes still goes through `lib/cut-gate.ts`, which caught the
 * one these rules got wrong in production (5:95's last words, cut with the
 * rukuh at a breath inside the ayah).
 */
import { ENVELOPE_RATE } from "@/lib/audio-onset";
import { loadBySurah } from "@/lib/quran-corpus";
import type { CheckWord } from "@/lib/cut-check";

type Range = { startSeconds: number; endSeconds: number };

/**
 * A gap this short between the surah's last word and the Fatihah is still
 * looked at. It was 12s in the first version, and every join it skipped kept
 * a "sami'a Allahu liman hamidah" said 3-12s after the ayah (Ahmed Ali's
 * Ar-Rum, Al-Haqqah, Al-Baqarah, Yusuf); the guards and the gate stand
 * behind a short one as behind a long one.
 */
export const MIN_BREAK_SECONDS = 3;
/** Over this share voiced at recitation level, the stretch may be recitation. Rukuh measured 10-30%; Saba's slurred 34:14, 95%. */
const MAX_VOICED_SHARE = 0.45;
/** The surah's words that make a rakah's last word one: this many within this long. */
const RUN_WORDS = 3;
const RUN_SECONDS = 10;
/** A run of full voice this long may be recitation the measurer didn't place. */
const MAX_VOICED_RUN_SECONDS = 4;

/**
 * The prayer's own words, normalised. A word of one, or the "الله" beside
 * one, is not the surah's even where the matcher placed it.
 */
const DHIKR = /اكبر|كبر$|حمده|^ا?سمع|^لمن$|^حم[دلظ][هةا]?$|سبحان|العظيم$|الاعلي$/;

/**
 * `cuts[i]` came from `fatihahOf[i]` (null for the tail), so a caller whose
 * gate refuses an extended cut can fall back to the Fatihah alone.
 */
export type RukuhPlan = { cuts: Range[]; fatihahOf: (Range | null)[]; flagged: string[] };

/**
 * `fatihahs` are the rakahs' Fatihah cuts in original seconds; `words` the
 * recording's measured words (`wordsForCheckFromLines`); `surah` what it is
 * filed under. `hearsSurah(from, to)` is asked last of each stretch to be cut
 * and should say whether the recitation's own words are in it (whisper's Qur'an
 * model in the pipeline); a stretch it can't clear is not cut.
 */
export async function rukuhCuts(input: {
  fatihahs: Range[];
  words: CheckWord[];
  env: ArrayLike<number>;
  surah: number;
  durationSeconds: number;
  hearsSurah: (from: number, to: number) => Promise<boolean>;
}): Promise<RukuhPlan> {
  const { words, env, surah, durationSeconds, hearsSurah } = input;
  const fatihahs = [...input.fatihahs].sort((a, b) => a.startSeconds - b.startSeconds);
  const ayat = loadBySurah().get(surah) ?? [];
  const inFatihah = (t: number) => fatihahs.some((c) => t >= c.startSeconds && t < c.endSeconds);

  const isDhikr = (i: number) => {
    if (DHIKR.test(words[i].text)) return true;
    if (words[i].text === "الله") return [words[i - 1], words[i + 1]].some((w) => w && DHIKR.test(w.text));
    return false;
  };
  const isSurah = (i: number) => words[i].placed?.surah === surah && !isDhikr(i) && !inFatihah((words[i].startSeconds + words[i].endSeconds) / 2);
  const surahIdx = words.map((_, i) => i).filter(isSurah);
  if (surahIdx.length < 20) return { cuts: fatihahs.map((c) => ({ ...c })), fatihahOf: [...fatihahs], flagged: [] };

  // The reciter's level: the 75th percentile over the surah's own words.
  const lv: number[] = [];
  for (const i of surahIdx) {
    for (let f = Math.floor(words[i].startSeconds * ENVELOPE_RATE); f < Math.floor(words[i].endSeconds * ENVELOPE_RATE); f++) lv.push(env[f]);
  }
  lv.sort((a, b) => a - b);
  const voice = lv[Math.floor(lv.length * 0.75)] ?? -20;
  const at = (f: number) => (f >= 0 && f < env.length ? env[f] : -100);
  // Smoothed over 0.15s: a note fading in a hall jitters by more than the 6 dB a rise is judged by.
  const sm = (f: number) => {
    let a = 0, n = 0;
    for (let k = f - 7; k <= f + 7; k++) if (k >= 0 && k < env.length) { a += env[k]; n++; }
    return n ? a / n : -100;
  };

  /** The first pause of 0.3s after `from`, 15 dB under the voice. */
  const firstPauseAfter = (from: number, limit: number) => {
    let run = 0;
    for (let f = Math.floor(from * ENVELOPE_RATE); f < Math.floor(limit * ENVELOPE_RATE); f++) {
      run = at(f) < voice - 15 ? run + 1 : 0;
      if (run >= 0.3 * ENVELOPE_RATE) {
        const near = f - run + 1;
        let far = f;
        while (far + 1 < env.length && env[far + 1] < voice - 15) far++;
        return near / ENVELOPE_RATE + Math.min((far - near + 1) / ENVELOPE_RATE / 2, 0.4);
      }
    }
    return null;
  };
  const longestVoicedRun = (a: number, b: number) => {
    let best = 0, run = 0;
    for (let f = Math.floor(a * ENVELOPE_RATE); f < Math.floor(b * ENVELOPE_RATE); f++) { run = at(f) >= voice - 8 ? run + 1 : 0; best = Math.max(best, run); }
    return best / ENVELOPE_RATE;
  };
  const voicedShare = (a: number, b: number) => {
    let v = 0, n = 0;
    for (let f = Math.floor(a * ENVELOPE_RATE); f < Math.floor(b * ENVELOPE_RATE); f++) { n++; if (at(f) >= voice - 15) v++; }
    return n ? v / n : 0;
  };
  /** Where the sound after `L` has died, or the low point before a new one rises. */
  const startAfter = (L: number, fallback: number) => {
    const from = Math.floor((L + 0.1) * ENVELOPE_RATE);
    const stop = Math.min(env.length - 1, Math.floor(fallback * ENVELOPE_RATE));
    let minF = from, run = 0;
    for (let f = from; f <= stop; f++) {
      const v = sm(f);
      if (v < sm(minF)) minF = f;
      run = v < voice - 20 ? run + 1 : 0;
      if (run >= 0.2 * ENVELOPE_RATE) return (f - run + 1) / ENVELOPE_RATE + 0.1;
      if (sm(minF) < voice - 6 && v > sm(minF) + 6) return minF / ENVELOPE_RATE;
    }
    return fallback;
  };
  /** A last token longer than its word, split at its deepest dip near the word's share. */
  const fusedSplit = (i: number): number | null => {
    const p = words[i].placed;
    if (!p || p.surah !== surah) return null;
    const word = ayat[p.ayah - 1]?.words[p.wordOfAyah];
    const tok = words[i].text;
    if (!word || tok.length <= word.length || !tok.startsWith(word.slice(0, Math.max(2, word.length - 1)))) return null;
    const w = words[i];
    const est = w.startSeconds + (w.endSeconds - w.startSeconds) * (word.length / tok.length);
    let lo = -1;
    for (let f = Math.floor((est - 0.8) * ENVELOPE_RATE); f <= Math.floor(Math.min(w.endSeconds, est + 0.8) * ENVELOPE_RATE); f++) {
      if (lo < 0 || sm(f) < sm(lo)) lo = f;
    }
    return lo > 0 && sm(lo) < voice - 8 ? lo / ENVELOPE_RATE : null;
  };

  /**
   * Where the word itself ends inside a token that runs on past it: the
   * word's share of the token's *voiced* frames. A token can hold the word, a
   * long silence and the next dhikr — Ahmed Ali's Al-Haqqah wrote "al-'azim"
   * and the rukuh's "sami'a" as one 13s token, his Yusuf "ar-rahimin" and
   * "sami'a" as one of 19s — and by its end the break was over.
   */
  const fusedWordEnd = (i: number): number | null => {
    const p = words[i].placed;
    if (!p || p.surah !== surah) return null;
    const word = ayat[p.ayah - 1]?.words[p.wordOfAyah];
    const tok = words[i].text;
    if (!word || tok.length <= word.length) return null;
    const a = Math.floor(words[i].startSeconds * ENVELOPE_RATE), b = Math.floor(words[i].endSeconds * ENVELOPE_RATE);
    // A real silence inside the token ends the word: what follows a pause is
    // the next thing said. Letters are no measure of a held madd's length.
    let quiet = 0;
    for (let f = a + Math.round(0.3 * ENVELOPE_RATE); f < b; f++) {
      quiet = sm(f) < voice - 20 ? quiet + 1 : 0;
      if (quiet >= 0.8 * ENVELOPE_RATE) return (f - quiet + 1) / ENVELOPE_RATE;
    }
    let voiced = 0;
    for (let f = a; f < b; f++) if (at(f) >= voice - 20) voiced++;
    const want = voiced * (word.length / tok.length);
    let n = 0;
    for (let f = a; f < b; f++) if (at(f) >= voice - 20 && ++n >= want) return f / ENVELOPE_RATE;
    return null;
  };

  /** Where a break after the surah word `last` begins, and whether it may be cut up to `until`. */
  const breakFrom = async (last: number, until: number): Promise<number | string | null> => {
    const L = fusedWordEnd(last) ?? words[last].endSeconds;
    if (until - L < MIN_BREAK_SECONDS) return null;
    const fp = firstPauseAfter(L, until);
    if (fp === null) return null;
    // The last spoken token before the pause that isn't dhikr.
    let anchor = last;
    for (let i = last + 1; i < words.length && words[i].startSeconds < fp; i++) if (!isDhikr(i)) anchor = i;
    const anchorEnd = anchor === last ? L : words[anchor].endSeconds;
    const ns = Math.min(anchor === last ? Infinity : fusedSplit(anchor) ?? Infinity, startAfter(anchorEnd, fp));
    if (until - ns < 1) return null;
    const run = longestVoicedRun(ns, Math.min(until, ns + 30));
    if (run > MAX_VOICED_RUN_SECONDS) return `${ns.toFixed(1)}: ${run.toFixed(1)}s of full voice after the surah`;
    const share = voicedShare(ns, until);
    if (share > MAX_VOICED_SHARE) return `${ns.toFixed(1)}: ${(share * 100).toFixed(0)}% voiced`;
    if (await hearsSurah(ns, until)) return `${ns.toFixed(1)}: the surah is heard in it`;
    return ns;
  };

  // A rakah's last word has the surah's words just before it; a Fatihah word
  // the matcher gave the surah does not. Ahmed Ali's Al-Ma'idah had the
  // Fatihah's "al-'alamin" and "yawm" placed as 5:108 and 5:109 three minutes
  // after 5:108 really ended, which made the break before them look like none.
  const inRun = (i: number) =>
    surahIdx.filter((j) => words[j].startSeconds <= words[i].startSeconds && words[j].startSeconds >= words[i].startSeconds - RUN_SECONDS).length >= RUN_WORDS;

  const cuts: Range[] = [];
  const fatihahOf: (Range | null)[] = [];
  const flagged: string[] = [];
  for (const c of fatihahs) {
    fatihahOf.push(c);
    if (c.startSeconds < 1) {
      cuts.push({ ...c });
      continue;
    }
    const before = surahIdx.filter((i) => words[i].endSeconds <= c.startSeconds && inRun(i));
    const from = before.length ? await breakFrom(before[before.length - 1], c.startSeconds) : null;
    if (typeof from === "number") cuts.push({ startSeconds: from, endSeconds: c.endSeconds });
    else {
      if (typeof from === "string") flagged.push(from);
      cuts.push({ ...c });
    }
  }
  // The tail: whatever follows the last rakah's last word, the salam included.
  const last = [...surahIdx].reverse().find(inRun) ?? surahIdx[surahIdx.length - 1];
  if (words[last].endSeconds > (fatihahs.at(-1)?.endSeconds ?? 0)) {
    const from = await breakFrom(last, durationSeconds);
    if (typeof from === "number") {
      cuts.push({ startSeconds: from, endSeconds: durationSeconds });
      fatihahOf.push(null);
    } else if (typeof from === "string") flagged.push(`tail ${from}`);
  }
  // A cut that ends after the next ayah's voice has already risen clips its
  // first sound: the owner heard 5:109 come in "sudden", "yawma" voiced from
  // 1403.6 and the cut running to 1404.04. If the sound rose out of real
  // quiet in the 1.2s before a cut's end, the end moves back to just before it.
  for (const c of cuts) {
    if (c.endSeconds >= durationSeconds - 0.5) continue;
    const endF = Math.floor(c.endSeconds * ENVELOPE_RATE);
    if (sm(endF) < voice - 15) continue;
    let onset = -1;
    for (let f = endF; f > endF - 1.2 * ENVELOPE_RATE && f > 0; f--) {
      if (sm(f) < voice - 20) { onset = f + 1; break; }
    }
    if (onset < 0) continue;
    while (onset < endF && sm(onset) < voice - 12) onset++;
    const ne = onset / ENVELOPE_RATE - 0.15;
    if (c.endSeconds - ne > 0.1 && ne > c.startSeconds) c.endSeconds = ne;
  }
  return { cuts, fatihahOf, flagged };
}
