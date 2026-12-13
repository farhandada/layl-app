/** A measured, fully lit timeline for a throwaway recording (the clip-feed tests). */
import { AYAH_TIMELINE_VERSION } from "../lib/ayah-timeline";
import { ayahOwnText, loadBySurah } from "../lib/quran-corpus";
import { WORDS_VERSION } from "../lib/word-light";

/**
 * Discover offers only passages lit word by word all the way (Dec 11 2026),
 * so each ayah gets as many evenly spaced word starts as the slide shows
 * words, for the first `lit` ayat (all by default; 0 = none measured).
 */
const wordsOf = (surahNumber: number, ayah: number) => {
  const a = loadBySurah().get(surahNumber)!.find((x) => x.ayah === ayah)!;
  return ayahOwnText(surahNumber, ayah, a.text).split(/\s+/).filter(Boolean).length;
};
export const timeline = (surahNumber: number, ayat: number, seconds: number, lit = ayat) => ({
  ...(lit > 0
    ? {
        wordsCheck: WORDS_VERSION,
        words: Array.from({ length: lit }, (_, i) => {
          const at = i * (seconds + 0.5);
          const n = wordsOf(surahNumber, i + 1);
          return { ayah: i + 1, at, starts: Array.from({ length: n }, (_, k) => at + (k * seconds) / n) };
        }),
      }
    : {}),
  version: AYAH_TIMELINE_VERSION,
  method: "forced",
  surahNumber,
  firstAyah: 1,
  lastAyah: ayat,
  coverage: 1,
  timings: Array.from({ length: ayat }, (_, i) => ({ ayah: i + 1, startSeconds: i * (seconds + 0.5), endSeconds: i * (seconds + 0.5) + seconds, confidence: 1 })),
});
