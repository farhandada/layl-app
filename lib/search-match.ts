/**
 * Matching a typed query against surah and reciter names, as pure functions.
 *
 * Search used to be a database `contains` on the raw strings, which is exact
 * about things nobody types exactly. "al kahf" found nothing, because the
 * surah is stored as "Al-Kahf" and a space is not a hyphen — and the same went
 * for "alkahf", "el kahf", "yaseen" and "baqara". Transliteration has no
 * single spelling, so the match has to be on what a name *sounds like written
 * down*, not on its bytes.
 *
 * The library is small enough — about a thousand recitations, fifteen reciters
 * — that the server loads a light index and matches here rather than teaching
 * Postgres any of this. That also keeps it testable: `pnpm test:search`.
 *
 * Free of Node and Prisma imports so the test can load it bare.
 */

/**
 * The Arabic article in the forms transliteration gives it, plus the "E" of
 * "Aal-E-Imran". They are dropped from both sides before comparing: nobody
 * searching "rahman" means to exclude "Ar-Rahman", and "al" alone would
 * otherwise match two thirds of the Qur'an.
 */
const ARTICLES = new Set([
  "al", "el", "an", "ar", "as", "ash", "at", "ath", "ad", "adh", "az", "aal", "e",
  "ال",
]);

/** Words that say what kind of thing is wanted without naming it. */
const NOISE = new Set([
  "surah", "sura", "surat", "sheikh", "shaykh", "shaikh", "qari",
  // سورة after `arabic()`: the taa marbuta folds to haa.
  "سوره",
]);

/**
 * Arabic folded to one spelling: no vowel marks or tatweel, every alif with a
 * hamza or madda a bare alif, taa marbuta as haa, alif maqsura as yaa, and the
 * article off the front. A phone keyboard and a printed name disagree on all
 * of these, and "الملك" typed has to find المُلك however it's stored.
 */
function arabic(word: string): string {
  const folded = word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
  // The article is glued on. Only taken off where a word is left behind, so
  // "آل" of آل عمران (folded to "ال") stays a word and is dropped below as
  // an article instead.
  return folded.length > 2 && folded.startsWith("ال") ? folded.slice(2) : folded;
}

/** Lowercased, unaccented, apostrophes closed up, everything else a space. */
export function words(text: string): string[] {
  return text
    // A number typed on an Arabic keyboard is the same number.
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’‘`ʿʾ]/g, "")
    .replace(/[^a-z0-9؀-ۿ]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => (/[؀-ۿ]/.test(w) ? arabic(w) : w));
}

/**
 * One spelling for the vowels and doubled letters transliteration can't agree
 * on, so "yaseen" and "yasin", "noor" and "nur", "muhammad" and "mohamed" each
 * come out the same. Applied to both sides; it is a key, never shown.
 */
function key(word: string): string {
  // A number is itself: squeezed like letters, "55" was Al-Ma'idah (5), "114"
  // Ibrahim (14) and "100" Yunus (found Dec 21 2026).
  if (/^\d+$/.test(word)) return word;
  return word
    .replace(/ee|ii|y(?=[^aeiou]|$)/g, "i")
    .replace(/oo|ou/g, "u")
    .replace(/o/g, "u")
    .replace(/e/g, "a")
    .replace(/(.)\1+/g, "$1");
}

/**
 * Edit distance, stopped early once it can't be within `max`. Two
 * neighbouring letters swapped count as one slip, not two: "khaf" for "kahf"
 * is the commonest way a thumb gets a word wrong, and counted as two it was
 * past the one slip a search forgives — "Nothing matched" for a surah whose
 * four letters were all there (Nov 2026).
 */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, before[j - 2] + 1);
      }
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

export type Name = {
  /** Keys of the words that carry the name: articles removed. */
  core: string[];
  /** The whole name run together, with and without its articles. */
  joined: string[];
};

export function nameOf(text: string): Name {
  const all = words(text).map(key);
  const core = all.filter((w) => !ARTICLES.has(w));
  return {
    core: core.length ? core : all,
    joined: [...new Set([all.join(""), core.join("")])].filter(Boolean),
  };
}

/** What was typed, reduced to the words that have to be found. */
export function queryTokens(query: string): string[] {
  const all = words(query).filter((w) => !NOISE.has(w));
  const core = all.filter((w) => !ARTICLES.has(w));
  // "al" on its own is still a search — for now, of everything it starts.
  const tokens = (core.length ? core : all).map(key);
  // "Ali Imran" is how many write Aal-E-Imran, and its "Ali" is the "Aal",
  // not a reciter: left in, it found only Ali Jaber's. Dropped here rather
  // than given to the surah as another name, or "ali" alone would find
  // everyone's surah 3.
  return tokens.filter((t, i) => !(/^(?:ali|ala|alai)$/.test(t) && tokens[i + 1]?.startsWith("imr")));
}

/**
 * How well one typed word matches a name: 3 for the word itself, 2 for the
 * start of it, 1 for a near miss, 0 for no match.
 *
 * A prefix counts because results appear as you type, and "kah" has to find
 * Al-Kahf before the "f" arrives. A near miss — one letter out — is only
 * allowed from four letters up: below that, one letter is most of the word,
 * and "nas" within one of "nur" is a different surah, not a typo.
 */
export function matchWord(token: string, name: Name): number {
  let best = 0;
  for (const candidate of [...name.core, ...name.joined]) {
    if (candidate === token) return 3;
    if (candidate.startsWith(token)) best = Math.max(best, 2);
    else if (token.length >= 4 && candidate.includes(token)) {
      // Inside a longer word, for the names written as one: "basit" in
      // Abdulbasit, "afasy" in Alafasi, where the article or the first half
      // is glued on and no amount of splitting on hyphens finds the seam.
      best = Math.max(best, 1);
    } else if (token.length >= 4 && token[0] === candidate[0]) {
      // Against the same-length start of the candidate too, so a slip in a
      // half-typed word ("baqra" for "baqarah") is still forgiven. Only from
      // the same first letter: a slip there makes another name, and
      // "husary", a reciter not in the library, came back as Yasser
      // Al-Dosari, one letter from "dusari" (Nov 22 2026).
      const head = candidate.slice(0, token.length + 1);
      if (distance(token, candidate, 1) <= 1 || distance(token, head, 1) <= 1) {
        best = Math.max(best, 1);
      }
    }
  }
  return best;
}

export type Searchable = {
  surah: Name;
  /** The surah's Arabic name, for queries typed in Arabic. */
  surahArabic?: Name;
  /** The other names the surah goes by (lib/surah-aliases.ts). */
  surahAlso?: Name[];
  title: Name;
  reciter: Name;
  /** Other spellings of the reciter's name (lib/reciter-aliases.ts). */
  reciterAlso?: Name[];
  surahNumber: number | null;
};

/**
 * A recitation's score for a query, or 0 if any typed word found nothing.
 *
 * Every word must land somewhere — surah, title, reciter or surah number — so
 * "maher kahf" is one recitation rather than everything by Maher plus every
 * Al-Kahf. Where it lands doesn't matter, which is what lets the two halves
 * of that query come from different fields.
 */
export function scoreTrack(tokens: string[], track: Searchable): number {
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const asNumber = /^\d+$/.test(token) ? Number(token) : null;
    const score = Math.max(
      asNumber !== null && asNumber === track.surahNumber ? 3 : 0,
      matchWord(token, track.surah),
      track.surahArabic ? matchWord(token, track.surahArabic) : 0,
      // Another name counts whole, or begun from four letters: a prefix of
      // three let "nas" find Ash-Sharh through "Alam Nashrah".
      ...(track.surahAlso ?? []).map((n) => {
        const m = matchWord(token, n);
        return m === 2 && token.length < 4 ? 0 : m;
      }),
      matchWord(token, track.title),
      matchWord(token, track.reciter),
      ...(track.reciterAlso ?? []).map((n) => matchWord(token, n)),
    );
    if (score === 0) return 0;
    total += score;
  }
  return total;
}

/**
 * The same test for a reciter: every typed word has to be part of the name,
 * or of one of its other spellings (`also`).
 */
export function scoreName(tokens: string[], name: Name, also: Name[] = []): number {
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const score = Math.max(matchWord(token, name), ...also.map((n) => matchWord(token, n)));
    if (score === 0) return 0;
    total += score;
  }
  return total;
}

/**
 * The scores worth showing, given everything that matched.
 *
 * Forgiveness is for when nothing fits. Once some result matched every typed
 * word exactly, the near misses beside it are noise: "falaq" found Al-Falaq
 * and also At-Talaq and Al-Alaq, one letter out each; "naba" found Saba. So
 * anything more than one prefix short of an exact match is dropped then —
 * which keeps An-Nasr under "nas", still being typed, and Al-Kahf under "kah".
 */
export function worthShowing(score: number, best: number, tokenCount: number): boolean {
  if (score <= 0) return false;
  if (best < 3 * tokenCount) return true;
  return score >= best - 1;
}

/**
 * The surahs a juz-level query means, or null when it isn't one.
 *
 * Only the two juz people ask for by name and that begin and end on a surah
 * boundary: 'Amma (30, An-Naba to An-Nas) and Tabarak (29, Al-Mulk to
 * Al-Mursalat). The rest start mid-surah, and a list of whole surahs would
 * claim a juz it doesn't hold.
 */
export function juzSurahs(query: string): [number, number] | null {
  const q = words(query).filter((w) => !NOISE.has(w)).map(key).join(" ");
  const m = /^(?:juz|juzz|jus|para|part|جزء)\s*(amma|ama|30|tabarak|29|عم|تبارك)$/.exec(q);
  if (!m) return null;
  return /amma|ama|30|عم/.test(m[1]) ? [78, 114] : [67, 77];
}
