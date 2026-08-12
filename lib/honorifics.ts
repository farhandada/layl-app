/**
 * Honorifics, kept out of the name.
 *
 * Reciter names arrived from two places that both attach titles: the
 * mp3quran.net seed ("Shaik Abu Bakr Al Shatri") and early YouTube autofill
 * ("Qari Ibrahim Idris"). Neither was a deliberate choice, and a title inside
 * the name field breaks sorting, search and autofill matching alike.
 */

/** Offered in the picker. Anything else can still be typed in. */
export const HONORIFIC_OPTIONS = ["Qari", "Sheikh"] as const;

/** What a reciter gets until someone says otherwise. */
export const DEFAULT_HONORIFIC = "Qari";

/**
 * Titles that precede a name, with their common transliterations.
 *
 * Deliberately does *not* include name particles like "Al" or "Abu": those are
 * part of the name, and dropping them turns "Abu Bakr Al Shatri" into
 * "Abu Bakr Shatri". This is why the honorific stripper in
 * lib/extract-reciter.ts isn't reused here — that one strips decoration
 * aggressively to compare two names, where losing a particle is harmless.
 */
const HONORIFIC_WORDS = new Set([
  "qari", "qaari", "qaree", "quari", "kari", "kaari",
  "sheikh", "shaikh", "shaykh", "sheik", "shiekh", "shaik", "shayk", "sheh",
  "ustadh", "ustaz", "ustadth", "ustad",
  "hafiz", "hafidh", "haafidh", "hafith",
  "mufti", "maulana", "molana", "moulana", "mawlana", "mullah",
  "imam", "imaam",
  "dr", "doctor", "prof", "professor",
]);

/**
 * Definite articles that can be glued to a title — "Al-Qari", "Ash-Shaykh".
 *
 * Matched only as a prefix *of a title*, never on their own, so the "Al" in
 * "Al Shatri" is left where it belongs.
 */
const ARTICLE_PREFIX = /^(?:al|ash|as|el|ul)[-']?/;

function normalize(word: string): string {
  return word.toLowerCase().replace(/[^a-z]/g, "");
}

/** Whether a single token is a title rather than part of the name. */
function isHonorificWord(word: string): boolean {
  const plain = normalize(word);
  if (!plain) return false;
  if (HONORIFIC_WORDS.has(plain)) return true;

  // "alqari" / "ashshaykh" — an article fused onto a title. The article alone
  // is never enough: bare "al" is a name particle.
  const withoutArticle = plain.replace(ARTICLE_PREFIX, "");
  return withoutArticle !== plain && HONORIFIC_WORDS.has(withoutArticle);
}

export type SplitName = {
  /** The name with any leading titles removed. */
  name: string;
  /** Titles that were found, in the order they appeared. */
  stripped: string[];
};

/**
 * Separates leading titles from a name.
 *
 * Only the leading run is considered. A title trailing a name is vanishingly
 * rare in this data, whereas words that merely *look* like one can legitimately
 * appear later, so scanning the whole string would risk mangling real names for
 * no practical gain.
 *
 * Falls back to the original when a name is nothing but titles, since an empty
 * name is worse than an untouched one.
 */
export function splitHonorific(raw: string): SplitName {
  const words = raw.trim().split(/\s+/).filter(Boolean);

  let i = 0;
  const stripped: string[] = [];
  while (i < words.length && isHonorificWord(words[i])) {
    stripped.push(words[i]);
    i++;
  }

  const name = words.slice(i).join(" ");
  if (!name) return { name: raw.trim(), stripped: [] };

  return { name, stripped };
}

/** Just the clean name. */
export function stripHonorific(raw: string): string {
  return splitHonorific(raw).name;
}

/**
 * How a reciter should be addressed: "Sheikh Maher Al Meaqli".
 *
 * Composed at render time rather than stored, for the same reason
 * `trackDisplayTitle` is: the name column stays canonical, so sorting, the A–Z
 * index, search and autofill matching keep working on the bare name while every
 * surface that *shows* a reciter can address them properly.
 *
 * The name is stripped first so a row that predates the backfill — or one typed
 * in by hand — reads "Sheikh Maher Al Meaqli" rather than doubling the title.
 * This is the same strip the write path in app/api/reciters/[id]/route.ts does,
 * so the two agree on what counts as a title.
 */
export function addressOf(name: string, honorific: string): string {
  const clean = stripHonorific(name);
  const title = honorific.trim();
  return title ? `${title} ${clean}` : clean;
}
