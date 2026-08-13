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
 * Titles that precede a name, keyed by the spelling this app writes down.
 *
 * Transliteration is inconsistent in exactly the way reciter names are, so the
 * variants are listed rather than matched loosely — "Shaykh", "Shaik" and
 * "Sheh" are the same title and all become "Sheikh". Storing the raw spelling
 * would put four different Sheikhs in the honorific column and make the picker
 * in components/reciter-honorific.tsx fall through to its free-text branch for
 * three of them.
 *
 * Deliberately does *not* include name particles like "Al" or "Abu": those are
 * part of the name, and dropping them turns "Abu Bakr Al Shatri" into
 * "Abu Bakr Shatri". This is why the honorific stripper in
 * lib/extract-reciter.ts isn't reused here — that one strips decoration
 * aggressively to compare two names, where losing a particle is harmless.
 */
const TITLE_VARIANTS: Record<string, readonly string[]> = {
  Qari: ["qari", "qaari", "qaree", "quari", "kari", "kaari"],
  Sheikh: ["sheikh", "shaikh", "shaykh", "sheik", "shiekh", "shaik", "shayk", "sheh"],
  Ustadh: ["ustadh", "ustaz", "ustadth", "ustad"],
  Hafiz: ["hafiz", "hafidh", "haafidh", "hafith"],
  Imam: ["imam", "imaam"],
  Mufti: ["mufti"],
  Maulana: ["maulana", "molana", "moulana", "mawlana"],
  Mullah: ["mullah"],
};

/**
 * Titles worth taking *out* of a name but never worth putting in as one.
 *
 * An academic title is not how a reciter is addressed, and it attaches to the
 * wrong people: a description saying "Dr" is usually introducing a lecturer or
 * a guest, not naming who is reciting. Keeping them here means "Dr Ahmad
 * Nufais" still yields the clean name "Ahmad Nufais" while
 * `canonicalHonorific` declines to offer "Dr" as a title to store.
 */
const STRIP_ONLY = ["dr", "doctor", "prof", "professor"];

/** Variant spelling -> the canonical title it stands for. */
const CANONICAL_BY_VARIANT = new Map<string, string>(
  Object.entries(TITLE_VARIANTS).flatMap(([canonical, variants]) =>
    variants.map((variant) => [variant, canonical] as const),
  ),
);

const HONORIFIC_WORDS = new Set<string>([
  ...CANONICAL_BY_VARIANT.keys(),
  ...STRIP_ONLY,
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

/**
 * The bare title a token stands for, or null when it isn't one.
 *
 * Returns the key rather than a boolean so the canonical spelling can be looked
 * up from the same pass that decides a word is a title at all — otherwise
 * "Ash-Shaykh" would have to have its article stripped twice, in two places
 * that could drift apart.
 */
function titleKey(word: string): string | null {
  const plain = normalize(word);
  if (!plain) return null;
  if (HONORIFIC_WORDS.has(plain)) return plain;

  // "alqari" / "ashshaykh" — an article fused onto a title. The article alone
  // is never enough: bare "al" is a name particle.
  const withoutArticle = plain.replace(ARTICLE_PREFIX, "");
  if (withoutArticle !== plain && HONORIFIC_WORDS.has(withoutArticle)) {
    return withoutArticle;
  }
  return null;
}

/** Whether a single token is a title rather than part of the name. */
function isHonorificWord(word: string): boolean {
  return titleKey(word) !== null;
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
 * The title this word stands for as this app spells it, or null.
 *
 * Null covers two different cases on purpose — a word that is no title at all,
 * and one from STRIP_ONLY that shouldn't be stored as one. Both mean the same
 * thing to a caller: don't put this in the honorific field.
 */
export function canonicalHonorific(word: string): string | null {
  const key = titleKey(word);
  return key ? (CANONICAL_BY_VARIANT.get(key) ?? null) : null;
}

/**
 * The title sitting immediately in front of a name, or null.
 *
 * Adjacency is the whole basis for trusting this. A title that directly
 * precedes the name a source gives — "Qari Ibrahim Idris" — is being used to
 * address that person, whereas a title found loose elsewhere in a caption is
 * as likely to belong to someone mentioned in passing. `splitHonorific` reads
 * the leading run only, which is exactly that guarantee.
 *
 * The first storable title wins, so "Sheikh Dr Ahmad" yields "Sheikh" rather
 * than being dropped over the "Dr" behind it.
 */
export function honorificInFrontOf(raw: string): string | null {
  for (const word of splitHonorific(raw).stripped) {
    const canonical = canonicalHonorific(word);
    if (canonical) return canonical;
  }
  return null;
}

/**
 * Whether a value is one of the titles this file can produce.
 *
 * The guard on the write path for an *inferred* honorific. Hand-editing on the
 * reciter page stays free text — a person typing knows what they mean — but a
 * title that arrived by way of a caption, a form field and an HTTP body should
 * only ever be one this file recognised in the first place.
 */
export function isCanonicalHonorific(value: string): boolean {
  return Object.hasOwn(TITLE_VARIANTS, value.trim());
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
