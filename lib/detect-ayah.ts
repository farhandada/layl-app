import { arabicWords, wordsMatch } from "@/lib/arabic";
import { loadCorpus, loadIndex, type Ayah } from "@/lib/quran-corpus";

/**
 * Locates a passage of recitation within the Qur'an from lossy text.
 *
 * Works the same for a Whisper transcript and for OCR'd captions: neither
 * matches the Uthmani text exactly, so comparison is fuzzy and per-word.
 *
 * Scoring is on the **longest contiguous run** of matching words, not on how
 * many of an ayah's words appear somewhere in the text. Bag-of-words scoring
 * was tried first and failed badly — short ayat built from common words
 * (Surah 91's are two to four words each) are "covered" by any long transcript
 * purely by chance, and a Furqan recitation was confidently reported as
 * Ash-Shams. Recitation is sequential, so sequence is the signal.
 */

/** A run shorter than this is coincidence, not a quotation. */
const MIN_RUN = 3;
/** Fraction of an ayah that must appear contiguously. */
const MIN_RUN_FRACTION = 0.5;
/** Below this, report nothing rather than guess. */
const MIN_CONFIDENCE = 0.5;
/**
 * Unmatched ayat that may sit inside one passage before it counts as two.
 *
 * Raised from 1 to 2 in Aug 2026, measured on a Youssef Gebril reel of
 * Al-Qalam 34–43. Ayat 34–39 and 42–43 both matched strongly (runs of 3 to 12
 * words), while 40 and 41 fell below the bar together — 40 is four words long,
 * so it needs three of them read perfectly to score at all, and whisper mangles
 * exactly that kind of short ayah in mujawwad. At a tolerance of one the
 * passage split in two and the longer half won, labelling a recitation that
 * plainly continued to 43 as ending at 39.
 *
 * It stays a small number rather than becoming a span: the run logic exists so
 * a stray match can't stretch a range across half a surah, and a gap that wide
 * is still what it was — two passages, not one.
 */
const MAX_GAP = 2;

export type AyahMatch = {
  surah: number;
  ayah: number;
  /** Longest contiguous run of matching words, as a fraction of the ayah. */
  score: number;
  runLength: number;
};

export type DetectionResult = {
  surahNumber: number;
  ayahStart: number;
  ayahEnd: number;
  /** 0–1, the mean score across the matched run. */
  confidence: number;
  matches: AyahMatch[];
};

/**
 * Longest run of consecutive words shared by an ayah and the text.
 *
 * Every offset pair is considered so a clip starting mid-ayah still matches.
 */
function longestWordRun(ayahWords: string[], textWords: string[]): number {
  let best = 0;

  for (let t = 0; t < textWords.length; t++) {
    // Can't beat the current best from here on.
    if (textWords.length - t <= best) break;

    for (let a = 0; a < ayahWords.length; a++) {
      if (ayahWords.length - a <= best) break;
      if (!wordsMatch(ayahWords[a], textWords[t])) continue;

      let run = 1;
      while (
        a + run < ayahWords.length &&
        t + run < textWords.length &&
        wordsMatch(ayahWords[a + run], textWords[t + run])
      ) {
        run++;
      }
      if (run > best) best = run;
    }
  }

  return best;
}

function scoreAyah(ayah: Ayah, textWords: string[]): AyahMatch | null {
  if (ayah.words.length === 0) return null;

  const runLength = longestWordRun(ayah.words, textWords);
  if (runLength < MIN_RUN) return null;

  const score = runLength / ayah.words.length;
  if (score < MIN_RUN_FRACTION) return null;

  return { surah: ayah.surah, ayah: ayah.ayah, score, runLength };
}

/**
 * The longest near-contiguous run of ayat, so a stray match elsewhere can't
 * stretch the range across half a surah.
 */
function longestAyahRun(matches: AyahMatch[]): AyahMatch[] {
  if (matches.length === 0) return [];

  const sorted = [...matches].sort((a, b) => a.ayah - b.ayah);
  let best: AyahMatch[] = [sorted[0]];
  let current: AyahMatch[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].ayah - sorted[i - 1].ayah <= MAX_GAP + 1) {
      current.push(sorted[i]);
    } else {
      current = [sorted[i]];
    }
    if (current.length > best.length) best = current;
  }

  return best;
}

export function detectAyahRange(text: string): DetectionResult | null {
  const textWords = arabicWords(text);
  if (textWords.length < MIN_RUN + 1) return null;

  const corpus = loadCorpus();
  const index = loadIndex();

  // Narrow to ayat sharing a distinctive word with the text. Enough words come
  // through correctly even in a poor transcript for this to find the passage.
  const candidates = new Set<number>();
  for (const word of new Set(textWords)) {
    const hits = index.get(word);
    if (hits) for (const i of hits) candidates.add(i);
  }

  const matches: AyahMatch[] = [];
  for (const i of candidates) {
    const match = scoreAyah(corpus[i], textWords);
    if (match) matches.push(match);
  }

  if (matches.length === 0) return null;

  const bySurah = new Map<number, AyahMatch[]>();
  for (const match of matches) {
    const list = bySurah.get(match.surah) ?? [];
    list.push(match);
    bySurah.set(match.surah, list);
  }

  // Total matched-run length wins, so a few long quotations beat many short
  // coincidental ones.
  let bestSurah = -1;
  let bestRun: AyahMatch[] = [];
  let bestWeight = -1;

  for (const [surah, list] of bySurah) {
    const run = longestAyahRun(list);
    const weight = run.reduce((sum, m) => sum + m.runLength, 0);
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSurah = surah;
      bestRun = run;
    }
  }

  if (bestRun.length === 0) return null;

  const confidence = bestRun.reduce((sum, m) => sum + m.score, 0) / bestRun.length;
  if (confidence < MIN_CONFIDENCE) return null;

  return {
    surahNumber: bestSurah,
    ayahStart: bestRun[0].ayah,
    ayahEnd: bestRun[bestRun.length - 1].ayah,
    confidence: Number(Math.min(confidence, 1).toFixed(3)),
    matches: bestRun,
  };
}
