/**
 * Decides whether a transcript is Qur'anic recitation at all.
 *
 * Everything else in the app answers "which passage is this?", and answers it
 * on the assumption that the recording is recitation in the first place. It
 * isn't always: a MrBeast video uploaded as a test came back labelled Surah
 * Yusuf, and a 58-minute English prank video is sitting in the library right
 * now under a surah name. The passage matchers cannot catch that on their own —
 * detectAyahRange scores how completely a *matched ayah* was quoted, so four
 * words of coincidence against a short ayah score 1.000 no matter what the
 * other ten thousand words in the recording were. This asks the opposite
 * question: how much of the recording is explained by the Qur'an?
 *
 * Pure and importable with tsx, like lib/edit-map.ts — the whisper side lives
 * in lib/detect-audio.ts. `pnpm test:recitation` runs it over labelled clips.
 */
import { arabicWords, wordsMatch } from "@/lib/arabic";
import { loadCorpus } from "@/lib/quran-corpus";

/**
 * Fraction of the recording's word pairs that must be Qur'anic to accept it.
 *
 * Measured by `pnpm test:recitation` over eleven labelled recordings, sampled
 * and transcribed exactly as an upload is. Whole recordings, not clips — the
 * 58-minute prank video and the 31-minute mujawwad both go through the same
 * three-window sample the gate uses:
 *
 *                        base model      small model
 *   recitation           0.670 – 0.875   0.707 – 0.905
 *   not recitation       0.000 – 0.405   0.155 – 0.500
 *
 * 0.6 is the one number that is correct under both. Under `small` it clears
 * every negative by 0.1 and every positive by 0.1; under `base` the margins are
 * wider still, at the cost of one false rejection (see WHISPER_VERIFY_MODEL in
 * lib/detect-audio.ts).
 *
 * The two numbers that set it, from either end:
 *
 *   0.500  an Arabic nasheed — religious Arabic singing, no Qur'an in it. The
 *          nearest thing to recitation that isn't recitation, along with a
 *          lecture quoting hadith at 0.387. Anything looser admits both.
 *   0.707  Abdul Basit mujawwad, the worst-transcribed genuine recitation
 *          found. Anything stricter starts turning away real recordings.
 */
export const MIN_RECITATION_COVERAGE = 0.6;

/**
 * Distinct word pairs needed before the score means anything.
 *
 * Recitation is slow, and whisper's base model is lossy on it: 30 seconds of
 * Al-Baqarah transcribed to three words, which is two pairs and no basis for a
 * verdict either way. Clips that short are reported as unjudgeable rather than
 * scored — see `verdict`. 45 seconds of Al-Fatihah cleared this comfortably at
 * 16 pairs, so the bar sits below the shortest thing anyone would upload.
 */
export const MIN_PAIRS_TO_JUDGE = 8;

export type RecitationVerdict =
  | { ok: true; coverage: number; pairs: number }
  | { ok: false; reason: "not-recitation"; coverage: number; pairs: number }
  /** Too little transcribable speech to score — silence, music, or a clip too
   *  short for the base model to get anything out of. */
  | { ok: false; reason: "nothing-to-judge"; coverage: number; pairs: number };

// ------------------------------------------------------------- corpus tables

type CorpusTables = {
  /** Every distinct normalised word in the Qur'an, by id. */
  vocabulary: string[];
  ids: Map<string, number>;
  /** Adjacent word-id pairs, packed as `a * stride + b`. */
  pairs: Set<number>;
  stride: number;
};

let tables: CorpusTables | null = null;

function corpusTables(): CorpusTables {
  if (tables) return tables;

  const ids = new Map<string, number>();
  const vocabulary: string[] = [];
  const idOf = (word: string): number => {
    let id = ids.get(word);
    if (id === undefined) {
      id = vocabulary.length;
      ids.set(word, id);
      vocabulary.push(word);
    }
    return id;
  };

  const corpus = loadCorpus();
  for (const ayah of corpus) for (const word of ayah.words) idOf(word);

  // Packed into one number rather than a string key: this set is looked up
  // once per candidate pair per transcript word pair, which is the hot loop.
  const stride = vocabulary.length;
  const pairs = new Set<number>();
  for (const ayah of corpus) {
    for (let i = 0; i + 1 < ayah.words.length; i++) {
      pairs.add(ids.get(ayah.words[i])! * stride + ids.get(ayah.words[i + 1])!);
    }
  }

  tables = { vocabulary, ids, pairs, stride };
  return tables;
}

/** Corpus words this transcribed word could plausibly be a mangling of. */
function candidateIds(word: string, cache: Map<string, number[]>): number[] {
  const cached = cache.get(word);
  if (cached) return cached;

  const { vocabulary, ids } = corpusTables();
  const exact = ids.get(word);
  const out = exact === undefined ? [] : [exact];
  // A linear sweep of the ~19k-word vocabulary. wordsMatch rejects on length
  // before it ever reaches Levenshtein, so this is far cheaper than it looks,
  // and it runs once per distinct word rather than once per occurrence.
  for (let i = 0; i < vocabulary.length; i++) {
    if (i !== exact && wordsMatch(vocabulary[i], word)) out.push(i);
  }

  cache.set(word, out);
  return out;
}

/**
 * Fraction of the text's **distinct** adjacent word pairs that some Qur'anic
 * word pair could have been transcribed into.
 *
 * Pairs rather than words, because single words prove nothing: Arabic function
 * words are all over the Qur'an, and an Arabic news bulletin scores 0.325 on
 * bare vocabulary overlap. Sequence is what recitation reproduces.
 *
 * **Distinct** because whisper gets stuck. The MrBeast clip transcribed as
 * "سيكون لديك" seventy times over, and the prank video as sixteen words looped
 * three hundred times; counting every occurrence let one accidental Qur'anic
 * pair carry an entire recording (the prank video scored 0.632 that way).
 * Counting each pair once makes a stuck transcript score as the handful of
 * distinct pairs it actually is.
 *
 * **Fuzzy** because verbatim matching fails on real recitation. Whisper mangles
 * mujawwad badly enough that an Abdul Basit recording shares almost no exact
 * pairs with the corpus (0.020) while still being unmistakably Surah Al-Infitar
 * to a matcher that tolerates the same edit distance the rest of the app does.
 */
export function quranCoverage(words: string[]): {
  coverage: number;
  pairs: number;
} {
  const distinct = new Set<string>();
  for (let i = 0; i + 1 < words.length; i++) {
    distinct.add(`${words[i]} ${words[i + 1]}`);
  }
  if (distinct.size === 0) return { coverage: 0, pairs: 0 };

  const { pairs, stride } = corpusTables();
  const cache = new Map<string, number[]>();
  let matched = 0;

  for (const pair of distinct) {
    const space = pair.indexOf(" ");
    const first = candidateIds(pair.slice(0, space), cache);
    if (first.length === 0) continue;
    const second = candidateIds(pair.slice(space + 1), cache);
    if (second.length === 0) continue;

    let found = false;
    for (const a of first) {
      for (const b of second) {
        if (pairs.has(a * stride + b)) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    if (found) matched++;
  }

  return { coverage: matched / distinct.size, pairs: distinct.size };
}

/** Whether a transcript reads as Qur'anic recitation. */
export function verdict(transcript: string): RecitationVerdict {
  const { coverage, pairs } = quranCoverage(arabicWords(transcript));

  if (pairs < MIN_PAIRS_TO_JUDGE) {
    return { ok: false, reason: "nothing-to-judge", coverage, pairs };
  }
  if (coverage < MIN_RECITATION_COVERAGE) {
    return { ok: false, reason: "not-recitation", coverage, pairs };
  }
  return { ok: true, coverage, pairs };
}

/** What to tell the user when a recording is turned away. */
export function rejectionMessage(result: RecitationVerdict): string {
  if (result.ok) return "";
  return result.reason === "nothing-to-judge"
    ? "Couldn't make out any recitation in this recording. This app only takes Qur'an recitation."
    : "This doesn't sound like Qur'an recitation, so it wasn't added. This app only takes Qur'an recitation.";
}
