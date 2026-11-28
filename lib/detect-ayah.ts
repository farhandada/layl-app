import { arabicWords, wordsMatch } from "@/lib/arabic";
import {
  BASMALA_WORDS,
  hasPrependedBasmala,
  loadCorpus,
  loadIndex,
  type Ayah,
} from "@/lib/quran-corpus";

/**
 * Locates a passage of recitation within the Qur'an from lossy text.
 *
 * Two matchers live here, for two kinds of text, and the difference between
 * them is the whole file.
 *
 * `detectAyahRange` is for a **transcript**: words in the order they were
 * recited. It places the text in the Qur'an as one sequence — see
 * `locatePassage`. `detectAyahRangeUnordered` is for **OCR'd captions**, where
 * the same line is read off several frames in a row and order means nothing;
 * it scores each ayah on its own, which is what the transcript matcher did too
 * until Nov 2026.
 *
 * Why the transcript matcher changed, measured on 81 clips of known surah and
 * range cut from 27 reciters' recordings (`pnpm test:detect-clips`). Scoring
 * ayah by ayah, handed **the exact text of the passage** — no model, no
 * mishearing — got the range right on 74 and wrote 6 wrong ones at confidence
 * 1.000. Nothing about the transcript was at fault:
 *
 *   An-Nazi'at 1-24  -> 6-24   ayat 1-5 are two words each, and a run of three
 *                              words inside one ayah is the least it would count
 *   Al-Ghashiyah 1-20 -> 1-13  same, at 14-16
 *   Al-Kafirun 5-6   -> 3-6    ayat 3 and 5 are the same words
 *   Al-Qari'ah 9-11  -> Al-Haqqah 3   "وما ادراك ما" opens both
 *
 * Every one of those is the same mistake: an ayah was asked whether it appears
 * *somewhere* in the text, when recitation is a sequence and the question is
 * where the text sits in the Qur'an. Asked that way the exact text scores 81 of
 * 81, and the model's own transcripts went from 63 right (14 wrong ones applied
 * without asking) to 80 (1). The same run tried three other models, from 19MB
 * to eight times this one's size, and none labelled better than the model
 * already here — the transcripts were never the weak half.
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

/**
 * Each ayah scored on its own against the whole text, in no particular order.
 *
 * Kept for captions and nothing else. OCR reads one frame every few seconds,
 * so a caption that stays up comes back three or four times running, and a
 * matcher that follows the text in order sees each repeat as the reciter going
 * backwards. Do not point a transcript at this: see the table at the top of
 * the file for what it does to short and repeated ayat.
 */
export function detectAyahRangeUnordered(text: string): DetectionResult | null {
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

/** The Qur'an as one run of words, each remembering the ayah it came from. */
type StreamWord = { word: string; ayahIndex: number };

let streamCache: StreamWord[] | null = null;
let positionsCache: Map<string, number[]> | null = null;

/**
 * Words appearing more often than this say nothing about where a passage is.
 * They still count once the passage is found; they just don't get a vote.
 */
const MAX_VOTING_OCCURRENCES = 400;

/**
 * An ayah's words as they are recited *within* the surah — without the Basmala
 * the edition glues to the front of ayah 1. Left in, those four words sit at
 * the head of 112 surahs and every opening would vote for all of them.
 */
function ownWords(ayah: Ayah): string[] {
  return ayah.ayah === 1 && hasPrependedBasmala(ayah.surah)
    ? ayah.words.slice(BASMALA_WORDS)
    : ayah.words;
}

function loadStream(): { stream: StreamWord[]; positions: Map<string, number[]> } {
  if (streamCache && positionsCache) {
    return { stream: streamCache, positions: positionsCache };
  }

  const stream: StreamWord[] = [];
  loadCorpus().forEach((ayah, ayahIndex) => {
    for (const word of ownWords(ayah)) stream.push({ word, ayahIndex });
  });

  const positions = new Map<string, number[]>();
  stream.forEach((entry, position) => {
    const list = positions.get(entry.word);
    if (list) list.push(position);
    else positions.set(entry.word, [position]);
  });
  for (const [word, list] of positions) {
    if (list.length > MAX_VOTING_OCCURRENCES) positions.delete(word);
  }

  streamCache = stream;
  positionsCache = positions;
  return { stream, positions };
}

/**
 * Width, in words, of the bins the votes are counted in. A transcript drifts
 * against the text as words are dropped and doubled, so votes for the right
 * place land near each other rather than on one offset; three adjacent bins
 * are summed, which forgives about a bin and a half either way.
 */
const VOTE_BIN_WORDS = 16;
/** Bins this far from the winner are a different place, not the same one. */
const SAME_PLACE_BINS = 4;

/**
 * How much of an ayah has to be heard for it to count as recited.
 *
 * Half, so that a two-word ayah counts on one word — the opening of An-Nazi'at
 * is five of them in a row — while an ayah the clip merely clipped the edge of
 * does not drag the range out to include it.
 */
const AYAH_HEARD_FRACTION = 0.5;

/**
 * Fewest words that must line up before a passage is reported at all. Below
 * it, an alignment is two or three common words that happened to fall in
 * order, which any Arabic sentence will manage somewhere in 77,000 words.
 */
const MIN_ALIGNED_WORDS = 4;

/**
 * When the second-best place has nearly as many votes as the best, the text
 * fits two places — a refrain, or a narrative told in the same words in two
 * surahs — and the confidence is held to this, under every auto-apply bar, so
 * a person decides. Naming the wrong one confidently is the "Sad 74" trap in
 * CLAUDE.md; this is the same trap seen from the matcher's side.
 */
const AMBIGUOUS_MARGIN = 1.2;
const AMBIGUOUS_CONFIDENCE = 0.6;
/**
 * Share of an alignment that must fall in one surah for it to be labelled as
 * that surah unasked. A reciter finishing one surah commonly runs a few words
 * into the opening of the next; a quarter is well past that.
 */
const MIN_SINGLE_SURAH_SHARE = 0.75;
/** Al-Fatihah's length in the word stream, Basmala included. */
const FATIHAH_STREAM_WORDS = 29;

/**
 * Longest text aligned in one piece, in words. Past it the text is located a
 * piece at a time: the alignment table is words-heard by words-searched, and
 * an hour of recitation in one piece is hundreds of megabytes on a machine
 * that has one gigabyte in total.
 */
const MAX_SINGLE_PASS_WORDS = 1200;
const PIECE_WORDS = 600;

type Placement = {
  surah: number;
  /** Words of the text that lined up with the passage. */
  aligned: number;
  /** Words of the text considered. */
  heard: number;
  /** Words of the Qur'an between the first and last ayah counted. */
  spanned: number;
  /** Of those, how many the text supplied. */
  supplied: number;
  /** Best place's votes over the runner-up's. */
  margin: number;
  /**
   * How much of the alignment fell in the surah it is reported as. Under 1
   * when the recitation ran on into the next surah — the short surahs at the
   * end of the Qur'an are recited three and four at a time.
   */
  share: number;
  matches: AyahMatch[];
  /**
   * For each word of the text, the corpus index of the ayah it lined up with,
   * or -1. Only words of ayat that were counted: a word that fell on an ayah
   * too thinly heard to count, or on the far side of a surah boundary, is
   * unplaced like any other.
   */
  placed: Int32Array;
  /** For each placed word, its position in the corpus's word stream; -1 where unplaced. */
  placedAt: Int32Array;
};

/**
 * Where one stretch of transcript sits in the Qur'an.
 *
 * In two steps, because the first is cheap and the second is exact. Every
 * distinctive word votes for the places the passage would have to start for
 * that word to be where it was heard; the true place collects a vote from
 * nearly every word and anywhere else collects a handful. Then the text is
 * aligned word for word against that neighbourhood only — the same local
 * alignment used to compare two DNA sequences — which is what tolerates a
 * dropped word, a doubled one, an isti'adha in front or a "sadaqa Allah"
 * behind without losing the thread.
 */
function locatePassage(words: string[]): Placement | null {
  const { stream, positions } = loadStream();
  const corpus = loadCorpus();

  const votes = new Map<number, number>();
  const lastVoter = new Map<number, number>();
  words.forEach((word, i) => {
    for (const position of positions.get(word) ?? []) {
      const bin = Math.floor((position - i) / VOTE_BIN_WORDS);
      // One vote per heard word per place, or a refrain votes for itself.
      if (lastVoter.get(bin) === i) continue;
      lastVoter.set(bin, i);
      votes.set(bin, (votes.get(bin) ?? 0) + 1);
    }
  });
  if (votes.size === 0) return null;

  const around = (bin: number) =>
    (votes.get(bin - 1) ?? 0) + (votes.get(bin) ?? 0) + (votes.get(bin + 1) ?? 0);

  let best = 0;
  let bestBin = 0;
  for (const bin of votes.keys()) {
    const total = around(bin);
    if (total > best) {
      best = total;
      bestBin = bin;
    }
  }
  // The runner-up is the best *other* place the text could sit — but not an
  // Al-Fatihah in front of a surah, which is not a rival reading of the
  // passage. It is the opening of the rakah, heard as well as the surah
  // rather than instead of it; counted as a rival it capped a reel of
  // Al-Fatihah then At-Tin as "fits two places".
  const openingBin = (bin: number) =>
    bin * VOTE_BIN_WORDS < FATIHAH_STREAM_WORDS && (bin + 1) * VOTE_BIN_WORDS > -words.length;
  const bestIsOpening = openingBin(bestBin);
  let runnerUp = 0;
  for (const bin of votes.keys()) {
    if (Math.abs(bin - bestBin) <= SAME_PLACE_BINS) continue;
    if (!bestIsOpening && openingBin(bin)) continue;
    runnerUp = Math.max(runnerUp, around(bin));
  }

  const from = Math.max(0, (bestBin - 3) * VOTE_BIN_WORDS);
  const to = Math.min(
    stream.length,
    (bestBin + 4) * VOTE_BIN_WORDS + words.length + 2 * VOTE_BIN_WORDS,
  );
  const width = to - from + 1;

  // Smith-Waterman: +2 for a word that matches, -1 for one that doesn't or is
  // skipped on either side, never below zero.
  const score = new Int32Array((words.length + 1) * width);
  const step = new Uint8Array((words.length + 1) * width);
  let top = 0;
  let topI = 0;
  let topJ = 0;

  for (let i = 1; i <= words.length; i++) {
    for (let j = 1; j < width; j++) {
      const cell = i * width + j;
      const same = wordsMatch(words[i - 1], stream[from + j - 1].word);
      const diagonal = score[cell - width - 1] + (same ? 2 : -1);
      const skipHeard = score[cell - width] - 1;
      const skipText = score[cell - 1] - 1;

      let value = 0;
      let via = 0;
      if (diagonal > value) {
        value = diagonal;
        via = 1;
      }
      if (skipHeard > value) {
        value = skipHeard;
        via = 2;
      }
      if (skipText > value) {
        value = skipText;
        via = 3;
      }
      score[cell] = value;
      step[cell] = via;
      if (value > top) {
        top = value;
        topI = i;
        topJ = j;
      }
    }
  }
  if (top === 0) return null;

  const heardOf = new Map<number, number>();
  const placed = new Int32Array(words.length).fill(-1);
  const placedAt = new Int32Array(words.length).fill(-1);
  let aligned = 0;
  for (let i = topI, j = topJ; i > 0 && j > 0 && step[i * width + j] !== 0; ) {
    const via = step[i * width + j];
    if (via === 1) {
      const entry = stream[from + j - 1];
      if (wordsMatch(words[i - 1], entry.word)) {
        aligned++;
        placed[i - 1] = entry.ayahIndex;
        placedAt[i - 1] = from + j - 1;
        heardOf.set(entry.ayahIndex, (heardOf.get(entry.ayahIndex) ?? 0) + 1);
      }
      i--;
      j--;
    } else if (via === 2) {
      i--;
    } else {
      j--;
    }
  }
  if (aligned < MIN_ALIGNED_WORDS) return null;

  const lengthOf = (ayahIndex: number) => ownWords(corpus[ayahIndex]).length;
  const counted = [...heardOf.keys()]
    .filter((a) => heardOf.get(a)! / lengthOf(a) >= AYAH_HEARD_FRACTION)
    .sort((x, y) => x - y);
  if (counted.length === 0) return null;

  // One surah per placement: an alignment that runs across a surah boundary
  // is reported as the side most of it fell on.
  const perSurah = new Map<number, number>();
  for (const a of counted) {
    const surah = corpus[a].surah;
    perSurah.set(surah, (perSurah.get(surah) ?? 0) + heardOf.get(a)!);
  }
  const surah = [...perSurah].sort((x, y) => y[1] - x[1])[0][0];
  const mine = counted.filter((a) => corpus[a].surah === surah);
  const inAll = [...perSurah.values()].reduce((n, v) => n + v, 0);
  const share = (perSurah.get(surah) ?? 0) / Math.max(1, inAll);

  const counts = new Set(mine);
  for (let i = 0; i < placed.length; i++) {
    if (placed[i] !== -1 && !counts.has(placed[i])) {
      placed[i] = -1;
      placedAt[i] = -1;
    }
  }

  let spanned = 0;
  let supplied = 0;
  for (let a = mine[0]; a <= mine[mine.length - 1]; a++) {
    spanned += lengthOf(a);
    supplied += heardOf.get(a) ?? 0;
  }

  return {
    surah,
    aligned,
    heard: words.length,
    spanned,
    supplied,
    margin: runnerUp === 0 ? Infinity : best / runnerUp,
    share,
    placed,
    placedAt,
    matches: mine.map((a) => ({
      surah,
      ayah: corpus[a].ayah,
      score: Math.min(1, heardOf.get(a)! / lengthOf(a)),
      runLength: heardOf.get(a)!,
    })),
  };
}

/**
 * How many of the heard words are an Al-Fatihah recited in front of — or
 * between the parts of — some other surah.
 *
 * Those words are not evidence against the passage; they are the opening of
 * the rakah it was recited in, and the import takes them out. Counted as
 * unexplained they sank a correct label: a reel of Al-Fatihah then At-Tin
 * came back as At-Tin at 0.55 — 33 of its 60 words — and went to Needs
 * tagging with the right answer on it, while the same eight ayat alone score
 * 0.94.
 *
 * Only Al-Fatihah. A second surah's words stay in the count on purpose: a
 * clip that is half one surah and half another *should* score low under
 * either name, because one label is wrong for half of it.
 *
 * Costs nothing on a plain clip — `placeWords` only looks again at stretches
 * the first alignment stepped over, and a passage on its own leaves none.
 */
function openingWords(words: string[], subject: number): number {
  if (subject === FATIHAH_SURAH) return 0;
  // Fewer words than a Fatihah has cannot be hiding one.
  if (words.length < MIN_WORDS_TO_HOLD_A_FATIHAH) return 0;
  return placeWords(words).filter((w) => w?.surah === FATIHAH_SURAH).length;
}

const FATIHAH_SURAH = 1;
const MIN_WORDS_TO_HOLD_A_FATIHAH = 30;

/**
 * The surah and ayah range a transcript was recited from.
 *
 * Confidence is the lower of two fractions, because each catches what the
 * other cannot see: how much of what was *heard* the passage accounts for
 * (low when the text is mostly something else — talk, dhikr, another surah),
 * and how much of the *passage* was heard (low when the range was stretched
 * across ayat the transcript never supplied). The matcher this replaced
 * scored only matched ayat against themselves, which is how a range missing
 * five ayat came back at 1.000.
 */
export function detectAyahRange(text: string): DetectionResult | null {
  const words = arabicWords(text);
  if (words.length < MIN_ALIGNED_WORDS) return null;

  const pieces: string[][] = [];
  if (words.length <= MAX_SINGLE_PASS_WORDS) {
    pieces.push(words);
  } else {
    const count = Math.ceil(words.length / PIECE_WORDS);
    const size = Math.ceil(words.length / count);
    for (let i = 0; i < words.length; i += size) pieces.push(words.slice(i, i + size));
  }

  const placed = pieces
    .map(locatePassage)
    .filter((p): p is Placement => p !== null);
  if (placed.length === 0) return null;

  // The surah most of the recording lined up with. Pieces that landed
  // elsewhere — an opening Fatihah, a second surah — are somebody else's
  // question (`findSections`); they neither name this passage nor count
  // against it.
  const weight = new Map<number, number>();
  for (const p of placed) weight.set(p.surah, (weight.get(p.surah) ?? 0) + p.aligned);
  const surah = [...weight].sort((x, y) => y[1] - x[1])[0][0];
  const mine = placed.filter((p) => p.surah === surah);

  const sum = (pick: (p: Placement) => number) => mine.reduce((n, p) => n + pick(p), 0);
  const explained =
    sum((p) => p.aligned) / Math.max(1, sum((p) => p.heard) - openingWords(words, surah));
  const covered = sum((p) => p.supplied) / sum((p) => p.spanned);
  let confidence = Math.min(explained, covered, 1);

  if (confidence < MIN_CONFIDENCE) return null;
  if (Math.min(...mine.map((p) => p.margin)) < AMBIGUOUS_MARGIN) {
    confidence = Math.min(confidence, AMBIGUOUS_CONFIDENCE);
  }
  // A recitation that runs through several surahs has no one right label.
  // Neighbouring surahs are neighbours in the text too, so the alignment
  // walks straight through them and every word is explained: Al-Ikhlas,
  // Al-Falaq and An-Nas recited together came back as "Al-Falaq 1-5" at
  // 0.829, over the bar, for a clip that is two-thirds something else. Held
  // for a person, like text that fits two places.
  if (Math.min(...mine.map((p) => p.share)) < MIN_SINGLE_SURAH_SHARE) {
    confidence = Math.min(confidence, AMBIGUOUS_CONFIDENCE);
  }

  const matches = mine.flatMap((p) => p.matches).sort((a, b) => a.ayah - b.ayah);

  return {
    surahNumber: surah,
    ayahStart: matches[0].ayah,
    ayahEnd: matches[matches.length - 1].ayah,
    confidence: Number(confidence.toFixed(3)),
    matches,
  };
}

/** Where a heard word sits in the Qur'an. */
export type PlacedWord = {
  surah: number;
  ayah: number;
  /** Where in its ayah: the first word, the last, both (a one-word ayah) or neither. */
  firstOfAyah: boolean;
  lastOfAyah: boolean;
  /** The ayah's word after this one (normalised), or null at its end. */
  nextWord: string | null;
  /** Which of its ayah's own words it is, from 0. */
  wordOfAyah: number;
};

/**
 * A stretch this short, left over between two placed passages, is not looked
 * at again: it is a dropped word or a doubled one, not a recitation of its own.
 * Al-Fatihah — the shortest thing worth finding inside a recording — is 25
 * words without its Basmala.
 */
const MIN_LEFTOVER_WORDS = 8;

/**
 * A placement is kept only if this share of the words it spans lined up.
 * Lower than the confidence floor on purpose: a stretch here may be a passage
 * with a cough in it, and the question is which words are Qur'an, not whether
 * to put a label on the whole.
 */
const MIN_PLACED_DENSITY = 0.4;

/**
 * Every word of a transcript, placed in the Qur'an or left unplaced.
 *
 * `detectAyahRange` answers "what is this recording"; this answers "what is
 * each part of it", which is the question a Taraweeh recording asks — an
 * Al-Fatihah, part of a surah, the dhikr of rukuh and sujood, Al-Fatihah
 * again. One alignment follows one passage and steps over whatever interrupts
 * it, so the interruptions are handed back and placed in their turn: the
 * surah is found first, and each Fatihah is what is left between its parts.
 *
 * `words` must already be normalised (`arabicWords`), so the indices returned
 * are the caller's own.
 */
function firstOfAyahAt(stream: StreamWord[], at: number): number {
  let i = at;
  while (i > 0 && stream[i - 1].ayahIndex === stream[at].ayahIndex) i--;
  return i;
}

export function placeWords(words: string[]): (PlacedWord | null)[] {
  const corpus = loadCorpus();
  const { stream } = loadStream();
  const out: (PlacedWord | null)[] = new Array(words.length).fill(null);

  const solve = (from: number, to: number) => {
    if (to - from < MIN_LEFTOVER_WORDS) return;

    // In pieces, for the same reason detectAyahRange works in pieces.
    if (to - from > MAX_SINGLE_PASS_WORDS) {
      const count = Math.ceil((to - from) / PIECE_WORDS);
      const size = Math.ceil((to - from) / count);
      for (let start = from; start < to; start += size) solve(start, Math.min(to, start + size));
      return;
    }

    const placement = locatePassage(words.slice(from, to));
    if (!placement) return;

    let first = -1;
    let last = -1;
    let count = 0;
    for (let i = 0; i < placement.placed.length; i++) {
      if (placement.placed[i] === -1) continue;
      if (first === -1) first = i;
      last = i;
      count++;
    }
    if (first === -1 || count / (last - first + 1) < MIN_PLACED_DENSITY) return;

    for (let i = first; i <= last; i++) {
      const ayahIndex = placement.placed[i];
      if (ayahIndex === -1) continue;
      const at = placement.placedAt[i];
      out[from + i] = {
        surah: corpus[ayahIndex].surah,
        ayah: corpus[ayahIndex].ayah,
        firstOfAyah: at === 0 || stream[at - 1].ayahIndex !== ayahIndex,
        lastOfAyah: at === stream.length - 1 || stream[at + 1].ayahIndex !== ayahIndex,
        nextWord: at < stream.length - 1 && stream[at + 1].ayahIndex === ayahIndex ? stream[at + 1].word : null,
        wordOfAyah: at - firstOfAyahAt(stream, at),
      };
    }

    // What came before, what came after, and anything long enough inside that
    // the alignment stepped over.
    solve(from, from + first);
    solve(from + last + 1, to);
    let gapStart = -1;
    for (let i = first; i <= last + 1; i++) {
      const unplaced = i <= last && placement.placed[i] === -1;
      if (unplaced && gapStart === -1) gapStart = i;
      if (!unplaced && gapStart !== -1) {
        solve(from + gapStart, from + i);
        gapStart = -1;
      }
    }
  };

  solve(0, words.length);
  return out;
}
