/**
 * Whether a recording's timeline follows what the reciter is saying, by
 * reading along with a second model.
 *
 * Asked for in Nov 2026 as "for mujawwad, or a reciter who repeats ayat
 * often, shouldn't follow-along be off?" — and answered by measuring each
 * recording rather than by a label, since what makes follow-along wrong is
 * the timeline and not the style. The CTC model (scripts/ctc_words.py) hears
 * the recording's words with the times they were said; a word that belongs to
 * the ayah lit at that moment agrees, and one heard under another ayah, or
 * under none, does not.
 *
 * Two measures were tried first and dropped:
 *  - **How much of the voice falls inside an ayah** ("lit share"). 1.000 on
 *    every forced timeline measured, because forced alignment runs each ayah
 *    on to the next by construction: a wrong ayah lights the voice as
 *    brightly as the right one.
 *  - **The aligner's own coverage**, which counts ayat placed, not voice
 *    accounted for, and said 0.95 for a recording where four of eight probes
 *    found nothing at the time given.
 *
 * Measured, Nov 22 2026, words of three letters or more: Abdulbasit's
 * mujawwad Al-Qiyamah (forced) 0.972, Abualnaja's Ash-Shu'ara (forced) 0.958,
 * Mustafa Ismail's mujawwad Al-Qiyamah (whisper-timed) 0.856. The control is
 * the same words against the same timeline with every ayah label moved one
 * over, which is a timeline exactly one ayah wrong: 0.08 to 0.14 on all three.
 * Moved three over, 0.06 to 0.08.
 */
import { arabicWords, wordsMatch } from "@/lib/arabic";
import { ayahOwnText, basmalaText, loadBySurah } from "@/lib/quran-corpus";

import type { HeardWord } from "@/lib/missed-passes";

export type { HeardWord };
type Range = { startSeconds: number; endSeconds: number };

/**
 * Fewer words heard than this and there is nothing to judge by: a short clip
 * of mujawwad can hold a dozen. Unjudged is offered, as it was before.
 */
const MIN_WORDS = 20;

/**
 * Words shorter than this (normalised) are left out: "من", "ما" and "لا" are
 * in every other ayah and would agree with any timeline.
 */
const MIN_LETTERS = 3;

export type ReadAlong = {
  /** Share of the heard words that belong to the ayah lit when they were said. */
  score: number | null;
  /** How many words it was judged by. */
  words: number;
};

/**
 * `words` are every word heard in the recording, in its original seconds;
 * `timings` the timeline in the same seconds; `breaks` the confirmed breaks,
 * which are meant to be dark and are left out. Only the stretch from the
 * first ayah's start to the last one's end is read: the isti'adha before and
 * whatever follows are not the surah's, and not the timeline's to light.
 */
export function readAlong(
  words: HeardWord[],
  timings: (Range & { ayah: number })[],
  surahNumber: number,
  breaks: Range[],
): ReadAlong {
  if (timings.length === 0) return { score: null, words: 0 };
  const text = ayahWords(surahNumber);
  const from = Math.min(...timings.map((t) => t.startSeconds));
  const to = Math.max(...timings.map((t) => t.endSeconds));

  let counted = 0;
  let agree = 0;
  for (const w of words) {
    const heard = arabicWords(w.text).join("");
    if (heard.length < MIN_LETTERS) continue;
    const t = (w.startSeconds + w.endSeconds) / 2;
    if (t < from || t >= to) continue;
    if (breaks.some((b) => t >= b.startSeconds && t < b.endSeconds)) continue;
    counted++;
    // Repeats can overlap a hair at their edges; any ayah lit then will do.
    const lit = timings.filter((a) => t >= a.startSeconds && t < a.endSeconds);
    if (lit.some((a) => (text.get(a.ayah) ?? []).some((x) => wordsMatch(x, heard)))) agree++;
  }
  if (counted < MIN_WORDS) return { score: null, words: counted };
  return { score: Math.round((agree / counted) * 1000) / 1000, words: counted };
}

/** Each ayah's own normalised words, the Basmala as ayah 0. */
export function ayahWords(surahNumber: number): Map<number, string[]> {
  const out = new Map(
    (loadBySurah().get(surahNumber) ?? []).map((a) => [
      a.ayah,
      arabicWords(ayahOwnText(surahNumber, a.ayah, a.text)),
    ]),
  );
  const basmala = basmalaText(surahNumber);
  if (basmala) out.set(0, arabicWords(basmala));
  return out;
}
