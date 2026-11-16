/**
 * Arabic text normalisation for fuzzy matching.
 *
 * Both sources we match against are lossy — Whisper drops and mangles
 * diacritics on melodic recitation, and Tesseract misreads tashkeel over video
 * overlays. So everything is folded to a bare consonantal skeleton before
 * comparison: harakat removed, alef and ya variants unified.
 */

/**
 * Harakat, tanween, sukun, tatweel and Quranic annotation marks.
 *
 * Deliberately excludes the superscript alef — see below.
 *
 * The maddah and the two combining hamzas (U+0653-0655) are in the set, and
 * until Nov 2026 they were not: the range stopped at sukun, so they fell
 * through to the "anything not a letter becomes a space" rule further down and
 * cut the word in two. ٱلضَّآلِّينَ came out as "الضا" and "لين", أُو۟لَٰٓئِكَ as
 * "اولا" and "يك" — 5,294 words carry a maddah, about one in fifteen of the
 * Qur'an, and every one that had letters after the mark stopped matching the
 * single word a transcript writes for it. Nothing announced it; it surfaced
 * when Al-Fatihah's own last word would not match itself.
 */
const DIACRITICS = /[ً-ٕـۖ-ۭ]/g;

/**
 * Superscript alef (ٰ) is a letter, not an ornament.
 *
 * Uthmani spelling writes صَٰلِحًا where modern spelling has صالحا, so deleting
 * it yields صلحا, which then fails to match anything a transcriber produces.
 * That single character silently broke matching: an 8-word run against
 * Al-Furqan 71 split into 4+3 and fell under the threshold, and the passage was
 * misreported as Surah 4. It must become a full alef.
 */
const SUPERSCRIPT_ALEF = /ٰ/g;

/** Superscript waw/ya — genuinely ornamental, absent from speech. */
const SUPERSCRIPTS = /[ۥۦ]/g;
/** Alef variants: آ أ إ ٱ */
const ALEF_FORMS = /[آأإٱ]/g;
const ALEF = "ا";
/** Anything outside the core Arabic letter block. */
const NON_ARABIC = /[^ء-ي\s]/g;

export function normalizeArabic(input: string): string {
  return input
    .replace(SUPERSCRIPT_ALEF, ALEF)
    .replace(DIACRITICS, "")
    .replace(SUPERSCRIPTS, "")
    .replace(ALEF_FORMS, ALEF)
    .replace(/ة/g, "ه") // ة -> ه
    .replace(/ى/g, "ي") // ى -> ي
    .replace(/ؤ/g, "و") // ؤ -> و
    .replace(/ئ/g, "ي") // ئ -> ي
    .replace(NON_ARABIC, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalised words, dropping single letters that carry no matching signal. */
export function arabicWords(input: string): string[] {
  return normalizeArabic(input)
    .split(" ")
    .filter((w) => w.length >= 2);
}

/** Levenshtein distance, iterative with two rows. */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n];
}

/** 0–1 similarity derived from edit distance. */
export function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - levenshtein(a, b) / longest;
}

/**
 * Whether two words are close enough to be the same word.
 *
 * Tolerance scales with length: a one-letter slip in a three-letter word is a
 * different word, but in a nine-letter word it's almost certainly a mis-hearing.
 */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;

  const shorter = Math.min(a.length, b.length);
  if (shorter < 3) return false;
  if (Math.abs(a.length - b.length) > 2) return false;

  const allowed = shorter <= 4 ? 1 : shorter <= 7 ? 2 : 3;
  return levenshtein(a, b) <= allowed;
}
