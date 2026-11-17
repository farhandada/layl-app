/**
 * Matching free-text surah names against the canonical list.
 *
 * Transliteration is wildly inconsistent in video titles — Yaseen/Ya-Sin,
 * Noor/Nur, Ikhlaas/Ikhlas, Muzammil/Muzzammil all refer to the same surah.
 * Rather than enumerate every spelling, names are folded to a normal form and
 * compared there; a short alias table covers what folding can't reach
 * (English names, and irregulars like Rehman or Kausar).
 */
import { SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";

/** Letters only \u2014 drops case, diacritics, apostrophes, hyphens and spaces. */
function core(token: string): string {
  return token
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
}

/** Regularises vowel doubling and gemination: Yaseen -> yasin, Noor -> nur. */
function collapse(token: string): string {
  return (
    token
      .replace(/ee/g, "i")
      .replace(/oo/g, "u")
      .replace(/aa/g, "a")
      .replace(/ii/g, "i")
      .replace(/uu/g, "u")
      .replace(/(.)\1+/g, "$1")
      // Trailing h only after a vowel: Baqarah -> baqara, but Fath stays fath.
      .replace(/([aeiou])h$/, "$1")
  );
}

/**
 * Every comparable form of a name \u2014 with and without a leading article.
 *
 * Stripping the article unconditionally was wrong: "An'am" genuinely begins
 * with "an", so it folded to "am" and stopped matching Al-An'am. Keeping both
 * forms lets "Al-An'am", "An'am" and "Anam" all meet on a shared key, without
 * having to guess whether a leading "an"/"al" is an article or part of the name.
 *
 * Order matters in the strip: "ash" before "as", "adh" before "ad", or
 * Ash-Shams folds to "hshams".
 */
export function foldVariants(token: string): string[] {
  const c = core(token);
  if (!c) return [];

  const stripped = c.replace(/^(adh|ash|al|ar|as|at|an|ad|az|el)(?=[a-z])/, "");
  const forms = new Set<string>([collapse(c)]);
  if (stripped !== c && stripped.length >= 2) forms.add(collapse(stripped));

  return [...forms];
}

/**
 * Alternative transliterations. Safe to match anywhere, because none of these
 * are ordinary English words.
 */
const ALIASES: Record<string, number> = {
  aliimran: 3,
  aalimran: 3,
  imran: 3,
  tauba: 9,
  baniisrail: 17,
  kahef: 18,
  mumin: 40,
  hamimsajdah: 41,
  zariyat: 51,
  dhariyat: 51,
  rehman: 55,
  juma: 62,
  tabarak: 67,
  dahr: 76,
  // "Al-Lail" is how a real YouTube title spelled Al-Layl, Nov 2026; folding
  // turns ay into ai nowhere, so it needs saying.
  lail: 92,
  dhuha: 93,
  inshirah: 94,
  iqra: 96,
  zilzal: 99,
  quraish: 106,
  kausar: 108,
  lahab: 111,
};

/**
 * English names of surahs — only consulted when the surrounding text is
 * clearly about the Qur'an.
 *
 * Matching these unconditionally was wrong: "time" is Al-Asr, so the caption
 * "had a great time" tagged a holiday video as surah 103. The same trap exists
 * for man, help, power, night, sun, cow and plenty more.
 */
const ENGLISH_ALIASES: Record<string, number> = {
  opening: 1,
  cow: 2,
  familyofimran: 3,
  women: 4,
  table: 5,
  tablespread: 5,
  cattle: 6,
  heights: 7,
  spoils: 8,
  repentance: 9,
  jonah: 10,
  joseph: 12,
  thunder: 13,
  abraham: 14,
  bee: 16,
  nightjourney: 17,
  cave: 18,
  mary: 19,
  prophets: 21,
  pilgrimage: 22,
  believers: 23,
  light: 24,
  criterion: 25,
  poets: 26,
  ant: 27,
  stories: 28,
  spider: 29,
  romans: 30,
  rome: 30,
  prostration: 32,
  confederates: 33,
  sheba: 34,
  originator: 35,
  forgiver: 40,
  consultation: 42,
  ornaments: 43,
  smoke: 44,
  kneeling: 45,
  dunes: 46,
  victory: 48,
  chambers: 49,
  mount: 52,
  star: 53,
  moon: 54,
  merciful: 55,
  event: 56,
  iron: 57,
  pleading: 58,
  exile: 59,
  friday: 62,
  hypocrites: 63,
  divorce: 65,
  prohibition: 66,
  sovereignty: 67,
  dominion: 67,
  pen: 68,
  reality: 69,
  noah: 71,
  resurrection: 75,
  man: 76,
  tidings: 78,
  dawn: 89,
  city: 90,
  sun: 91,
  night: 92,
  morning: 93,
  relief: 94,
  fig: 95,
  clot: 96,
  power: 97,
  decree: 97,
  clearproof: 98,
  earthquake: 99,
  chargers: 100,
  calamity: 101,
  rivalry: 102,
  time: 103,
  slanderer: 104,
  elephant: 105,
  smallkindness: 107,
  abundance: 108,
  disbelievers: 109,
  help: 110,
  palmfibre: 111,
  sincerity: 112,
  daybreak: 113,
  mankind: 114,
};

function buildLookup(extra: Record<string, number>[]): Map<string, number> {
  const map = new Map<string, number>();

  SURAH_NAMES.forEach((name, i) => {
    for (const form of foldVariants(name)) {
      // First writer wins, so an earlier surah is never overwritten by a
      // later one's article-stripped form.
      if (!map.has(form)) map.set(form, i + 1);
    }
  });

  for (const table of extra) {
    for (const [alias, number] of Object.entries(table)) {
      for (const form of foldVariants(alias)) {
        // Canonical names always win over aliases.
        if (!map.has(form)) map.set(form, number);
      }
    }
  }

  return map;
}

/** Canonical names plus transliteration variants. */
const LOOKUP = buildLookup([ALIASES]);
/** The above plus English names, for text already known to be Quranic. */
const LOOKUP_WITH_ENGLISH = buildLookup([ALIASES, ENGLISH_ALIASES]);

export type MatchOptions = {
  /**
   * Allow English surah names ("Cave", "Light", "Time"). Only pass true when
   * the surrounding text is clearly about the Qur'an.
   */
  allowEnglishNames?: boolean;
};

export type SurahMatch = { number: number; name: string };

/**
 * A surah match plus where it started in the source text.
 *
 * A character offset rather than a word index on purpose: callers slice the
 * original string to read what was written beside each surah, and rebuilding
 * that from tokens drops the punctuation. "Ayah 1-20" came back as "Ayah 1 20",
 * which no longer looks like a range.
 */
export type SurahOccurrence = SurahMatch & {
  charIndex: number;
  /**
   * Where the mention ends, one past its last character.
   *
   * Recorded so a caller can tell what sits *immediately* after the name from
   * what merely sits somewhere after it. `charIndex` alone can't: the mention
   * is one to three words long depending on which form matched, so "Al-Kahf
   * 1-2" and "Al-Kahf Part 1-2" are indistinguishable from the start offset.
   * parseTitle reads a bare ayah range only when nothing but punctuation
   * separates it from the name, and this is what makes that checkable.
   */
  endIndex: number;
  /**
   * Whether the word "Surah" (or Surat/Chapter) introduced it.
   *
   * The difference matters for deciding an upload spans several surahs. Plenty
   * of reciters are named after one — "Surah Furqan - Qari Ibrahim Idris" names
   * Al-Furqan and, incidentally, Ibrahim — so an unannounced match is far
   * weaker evidence than an announced one.
   */
  anchored: boolean;
};

export type Token = { word: string; index: number };

/**
 * Splits text into comparable words, keeping each one's offset. Apostrophes
 * stay inside words — splitting on them broke An'am into "An" + "am".
 */
export function tokenizeForMatching(text: string): Token[] {
  const tokens: Token[] = [];
  // \p{M} so an Arabic word written with its vowel marks stays one word
  // rather than splitting at every mark.
  const pattern = /[\p{L}\p{M}\p{N}'’ʼ]+/gu;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    tokens.push({ word: match[0], index: match.index });
  }
  return tokens;
}

/**
 * Arabic folded to the spelling a phone keyboard and a printed name share:
 * no marks or tatweel, bare alif, haa for taa marbuta, yaa for alif maqsura,
 * and no article. Kept apart from lib/search-match.ts's copy deliberately
 * small — this one only ever compares whole surah names.
 */
function foldArabic(word: string): string {
  const f = word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
  return f.length > 2 && f.startsWith("ال") ? f.slice(2) : f;
}

const ARABIC_NAMES = SURAH_NAMES_ARABIC.map((name) =>
  name.split(" ").map(foldArabic).join(" "),
);

/** The surah an Arabic name of one or two words is, or null. */
function matchArabicName(...nameWords: string[]): SurahMatch | null {
  const i = ARABIC_NAMES.indexOf(nameWords.map(foldArabic).join(" "));
  return i === -1 ? null : at(i + 1);
}

function at(number: number): SurahMatch | null {
  if (!Number.isInteger(number) || number < 1 || number > SURAH_NAMES.length) {
    return null;
  }
  return { number, name: SURAH_NAMES[number - 1] };
}

/** Direct lookup by number, for when a title used `18:1-10`. */
export function surahByNumber(number: number): SurahMatch | null {
  return at(number);
}

/** Resolves a single already-isolated name, e.g. "Ikhlaas". */
export function matchSurahName(
  token: string,
  { allowEnglishNames = false }: MatchOptions = {},
): SurahMatch | null {
  const lookup = allowEnglishNames ? LOOKUP_WITH_ENGLISH : LOOKUP;
  for (const form of foldVariants(token)) {
    const number = lookup.get(form);
    if (number) return at(number);
  }
  return null;
}

/**
 * Finds a surah anywhere in free text.
 *
 * Words are matched as whole tokens rather than substrings — searching for
 * "sad" (surah 38) inside a raw title would otherwise hit "sadaqah". Adjacent
 * word pairs are tried too, for names like "Ya Sin" or "Ali Imran".
 */
/**
 * Every distinct surah named in the text, in the order they appear.
 *
 * A single upload often covers more than one surah — a Taraweeh recording
 * titled "Surah Qaf + Surah Adh-Dhariyat" is two, and silently taking the
 * first (or last) mislabels it. Matches are non-overlapping: once "Adh
 * Dhariyat" is consumed as a pair, "Dhariyat" isn't counted again.
 */
/** A token that is nothing but digits, which no half of a surah name ever is. */
const NUMERIC = /^\d+$/;

/**
 * Words that say the next one is a person's name or a prayer's, not a surah's.
 *
 * Deliberately only what sits *directly* in front, and only for a name nobody
 * announced with "Surah": "Qari Yusuf recites Surah Yusuf" still finds Yusuf,
 * through the announced mention. The cost of a word wrongly on this list is a
 * title that fills in nothing, which the audio then answers; the cost of one
 * missing is a confident wrong label, which is why the list errs long.
 */
const NOT_A_SURAH_AFTER =
  /^(abdul|abdur|abdal|abdel|abdu|abd|abu|abi|bin|ibn|bint|sheikh|shaikh|shaykh|sheik|shaik|shk|qari|qaari|imam|ustadh|ustaz|ustad|mufti|maulana|mawlana|molana|moulana|hafiz|hafidh|dr|br|brother|sister|salat|salah|salatul|salaatul|salatil|namaz|namaaz|عبد|الشيخ|شيخ|القارئ|قارئ|الامام|الإمام|صلاة|صلاه)$/i;

/** The small words prose is held together with and a row of keywords lacks. */
const SENTENCE_WORD =
  /^(is|are|was|were|to|of|from|the|in|a|an|and|your|his|her|their|you|he|she|they|we|not|has|have|had|will|where|when|this|that|after|with|on|for|how|what|who|which|while|during|goes|went|said)$/i;

/**
 * Whether text reads as sentences rather than as a title's row of fields.
 *
 * "NEW Abdullah Abualnaja BREATHTAKING Tarawih 2026" is keywords with a name
 * in it; "Allah said this to the Prophet when the revelation paused" is prose.
 * The difference decides how much may be read out of it: a field can *be* a
 * surah or a reciter, while a word in a sentence is only a word — a caption
 * quoting a translation in English named four surahs it was not about
 * ("the Most High", "O Muhammad", "the morning", "the elephant").
 *
 * One small word can be an accident ("Imam of the Haram"); two is a sentence.
 */
export function readsAsProse(text: string): boolean {
  let small = 0;
  for (const token of tokenizeForMatching(text)) {
    if (SENTENCE_WORD.test(token.word) && ++small >= 2) return true;
  }
  return false;
}

export function findAllSurahsInText(
  text: string,
  options: MatchOptions = {},
): SurahOccurrence[] {
  const tokens = tokenizeForMatching(text);
  const words = tokens.map((t) => t.word);
  const found: SurahOccurrence[] = [];
  const seen = new Set<number>();

  // `lastWordIndex` is the final word the match consumed — the same word the
  // loop then skips past — so the recorded span covers the whole mention
  // however many words it took.
  const record = (
    hit: SurahMatch,
    wordIndex: number,
    lastWordIndex: number,
    anchored: boolean,
  ) => {
    if (seen.has(hit.number)) return;
    seen.add(hit.number);
    const last = tokens[lastWordIndex];
    found.push({
      ...hit,
      charIndex: tokens[wordIndex].index,
      endIndex: last.index + last.word.length,
      anchored,
    });
  };

  for (let i = 0; i < words.length; i++) {
    // "سورة" announcing an Arabic name, the way "Surah" announces one below.
    // Only announced: الملك, النور, الفتح and الرحمن are everyday words, and a
    // caption in Arabic is full of them. Two-word names (آل عمران) first.
    if (foldArabic(words[i]) === "سوره") {
      const pair = i + 2 < words.length ? matchArabicName(words[i + 1], words[i + 2]) : null;
      const single = !pair && i + 1 < words.length ? matchArabicName(words[i + 1]) : null;
      const hit = pair ?? single;
      if (hit) {
        const last = pair ? i + 2 : i + 1;
        record(hit, i, last, true);
        i = last;
      }
      continue;
    }

    // Announced by the word "Surah" — either a number or a name follows.
    if (/^(surah?|surat|sura|chapter)$/i.test(words[i])) {
      const numberAt = i + 1 < words.length && /^\d{1,3}$/.test(words[i + 1])
        ? i + 1
        : i + 2 < words.length &&
            /^(no|number|#)$/i.test(words[i + 1]) &&
            /^\d{1,3}$/.test(words[i + 2])
          ? i + 2
          : -1;

      if (numberAt > 0) {
        const hit = at(Number(words[numberAt]));
        if (hit) {
          record(hit, i, numberAt, true);
          i = numberAt;
          continue;
        }
      }

      // A name instead: try the two-word form first ("Adh Dhariyat", "Al Mulk").
      // Never across a number: folding strips digits, so "Qaf" + "1" collapses
      // to "qaf" and matches, quietly swallowing the 1 of "Surah Qaf 1-45" into
      // the name. It found the right surah either way, so this was invisible
      // until the recorded span started being read.
      if (i + 2 < words.length && !NUMERIC.test(words[i + 2])) {
        const pair = matchSurahName(words[i + 1] + words[i + 2], options);
        if (pair) {
          record(pair, i, i + 2, true);
          i += 2;
          continue;
        }
      }
      if (i + 1 < words.length) {
        const single = matchSurahName(words[i + 1], options);
        if (single) {
          record(single, i, i + 1, true);
          i += 1;
          continue;
        }
      }
      continue;
    }

    // A name that follows a person's title, or a prayer's, is that person or
    // that prayer. Found on real TikTok captions in Nov 2026: "Sheikh Abdul
    // Rahman Al-Sudais leading Salatul Taraweeh" was filed as Surah Ar-Rahman
    // over audio that was Aal-E-Imran 75-80, and "Salatul Fajr Athan in Masjid
    // Nabawi" — an adhan — as Surah Al-Fajr. The "once any surah is announced"
    // rule below cannot help either: nothing in those captions is announced.
    if (i > 0 && NOT_A_SURAH_AFTER.test(words[i - 1])) continue;

    // Unannounced. Two-word names first ("Ya Sin", "Ali Imran"), and not across
    // a number, for the reason above.
    if (i + 1 < words.length && !NUMERIC.test(words[i + 1])) {
      const pair = matchSurahName(words[i] + words[i + 1], options);
      if (pair) {
        record(pair, i, i + 1, false);
        i++; // consume both
        continue;
      }
    }

    if (words[i].length >= 2) {
      const single = matchSurahName(words[i], options);
      if (single) record(single, i, i, false);
    }
  }

  // A name that continues a list begun by an announced one is announced too:
  // "Surah Abasa, Ghashiyah, Al-Fajr, … and Adh-Dhuha" announces all seven.
  // Only plain list separators may sit between them — a comma, "and", "&",
  // "+", "/" — so "Surah Ar-Rahman by Sheikh Ibrahim" still leaves Ibrahim a
  // reciter. Found on a real YouTube title in Nov 2026 that was read as Abasa
  // alone, which kept the import from knowing it held several surahs.
  for (let k = 1; k < found.length; k++) {
    const prev = found[k - 1];
    const cur = found[k];
    if (cur.anchored || !prev.anchored) continue;
    const between = text.slice(prev.endIndex, cur.charIndex);
    if (/^[\s,&+/]*(?:and[\s,]*)?$/i.test(between) && /[,&+/]|\band\b/i.test(between)) {
      found[k] = { ...cur, anchored: true };
    }
  }

  // Once any surah is announced by name, treat the unannounced ones as noise:
  // they're overwhelmingly reciter names that happen to match ("Ibrahim").
  const anchored = found.filter((f) => f.anchored);
  return anchored.length > 0 ? anchored : found;
}

export function findSurahInText(
  text: string,
  options: MatchOptions = {},
): SurahMatch | null {
  // Apostrophes stay inside words — splitting on them broke An'am into "An"+"am".
  const words = text.split(/[^\p{L}\p{N}'’ʼ]+/u).filter(Boolean);

  // "Surah 36" / "Surah No. 112" — an explicit number wins outright.
  for (let i = 0; i < words.length; i++) {
    if (!/^(surah?|surat|sura|chapter)$/i.test(words[i])) continue;

    for (let j = i + 1; j < Math.min(i + 4, words.length); j++) {
      if (/^(no|number|#)$/i.test(words[j])) continue;
      if (/^\d{1,3}$/.test(words[j])) {
        const hit = at(Number(words[j]));
        if (hit) return hit;
      }
      break;
    }
  }

  // Two-word names first, so "Ali Imran" beats a stray match on "Ali".
  for (let i = 0; i < words.length - 1; i++) {
    const hit = matchSurahName(words[i] + words[i + 1], options);
    if (hit) return hit;
  }

  for (const word of words) {
    // Single letters and digits are too ambiguous to match on their own.
    if (word.length < 2) continue;
    const hit = matchSurahName(word, options);
    if (hit) return hit;
  }

  return null;
}
