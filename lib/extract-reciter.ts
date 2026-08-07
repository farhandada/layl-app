/**
 * Working out a reciter's name from a video's metadata.
 *
 * The governing rule is that a blank field beats a wrong one. The user can pick
 * from a dropdown in a second; a bogus name silently creates a junk reciter
 * profile that then has to be found and cleaned up.
 *
 * Deliberately does NOT read the description. Descriptions are free prose, and
 * scanning them for names produced clauses like "VRIC on their channel on March
 * th" — a sentence fragment with the digits stripped out. Descriptions remain
 * useful for finding the *surah* (that search is anchored on keywords), but for
 * a person's name only the title and the channel are trustworthy sources.
 */
import { levenshtein } from "@/lib/arabic";
import { matchSurahName } from "@/lib/surah-match";

export type KnownReciter = { id: string; name: string };

export type ReciterGuess = {
  /** The name to use — an existing reciter's exact name when one matched. */
  name: string;
  /** Where it came from, for explaining the guess. */
  source: "title" | "channel" | "existing";
  /** Set when this resolved to a reciter already in the library. */
  existingId: string | null;
};

/** Titles honour reciters; none of these are part of the name. */
const HONORIFICS = new Set([
  "sheikh", "shaikh", "shaykh", "sheik", "shiekh",
  "qari", "qaari", "qare", "quari",
  "ustadh", "ustaz", "ustadh",
  "imam", "hafiz", "hafidh", "haafidh",
  "mufti", "maulana", "molana", "moulana",
  "dr", "doctor", "prof",
  "al", "el", "as", "ash",
]);

/**
 * Ordinary English words. A personal name essentially never contains one, so a
 * single hit is strong evidence the text is prose rather than a name — this is
 * what rejects description fragments.
 */
const FUNCTION_WORDS = new Set([
  "a", "an", "the", "this", "that", "these", "those",
  "on", "in", "at", "to", "from", "with", "without", "for", "of", "by", "via",
  "and", "or", "but", "so", "if", "as", "than", "then", "when", "where",
  "how", "what", "why", "who", "which",
  "is", "are", "was", "were", "be", "been", "being", "am",
  "has", "have", "had", "do", "does", "did", "will", "would", "can", "could",
  "my", "your", "his", "her", "its", "our", "their", "them", "they", "we",
  "you", "he", "she", "it", "us", "me", "i",
  "all", "any", "some", "more", "most", "very", "just", "now", "here", "there",
  "watch", "subscribe", "like", "share", "comment", "follow", "link", "click",
  "please", "thanks", "thank", "welcome", "hello",
  "new", "latest", "full", "part", "episode", "ep", "vol", "volume",
  "live", "stream", "video", "audio", "clip", "short", "shorts", "reel",
  "beautiful", "emotional", "amazing", "best", "top", "heart", "soothing",
  "crying", "cry", "tears", "powerful", "must", "listen", "hear",
]);

/**
 * Words that mark a channel brand rather than a person.
 *
 * Two tiers: some are appended to a real name and can simply be dropped
 * ("Mishary Alafasy Official"), while others describe the channel itself and
 * mean the whole string is a brand ("Underrated Qurra").
 */
const STRIPPABLE_BRAND = new Set([
  "official", "officialchannel", "tv", "hd", "4k", "channel", "yt", "youtube",
]);

const BRAND_MARKERS = new Set([
  "recitation", "recitations", "reciters", "qurra", "quraa",
  "quran", "quraan", "qoran", "koran", "kuran",
  "islam", "islamic", "muslim", "deen", "iman", "imaan",
  "tilawat", "tilawah", "tilawa",
  "media", "productions", "production", "studio", "studios", "network",
  "podcast", "records", "entertainment", "films", "digital",
  "academy", "institute", "school", "centre", "center", "masjid", "mosque",
  "daily", "vibes", "hub", "zone", "world", "corner", "diaries", "moments",
  "voice", "voices", "sounds", "melodies", "heaven", "paradise", "peace",
  "archive", "archives", "library", "collection", "vault",
]);

const MONTHS = new Set([
  "january", "february", "march", "april", "may", "june", "july",
  "august", "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

/** A segment saying this is describing the recitation, not the reciter. */
const SURAH_KEYWORD = /\b(surah?|surat|sura|chapter|juz|para|ayah?|ayat|verses?)\b/i;

/**
 * Auto-generated titles that name the uploader, not the reciter.
 *
 * Instagram titles every reel "Video by <handle>". Splitting that on "by"
 * leaves the handle looking like a one-word name, so the whole title has to be
 * discarded rather than parsed.
 */
const PLACEHOLDER_TITLE = /^\s*(video|reel|post|photo|clip)\s+by\s+\S+\s*$/i;

/**
 * A dot inside a word marks a handle ("idris.academyy"), not a name. Initials
 * are still fine, since those are a single letter before the dot.
 */
const HANDLE_LIKE = /[\p{L}]{2,}\.[\p{L}]/u;

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Lowercased letters only, for set lookups. */
function key(word: string): string {
  return word.toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * Removes honorifics and appendable brand words, keeping the rest in order.
 * Returns null when nothing recognisable as a name survives.
 */
function stripDecoration(raw: string): string | null {
  const kept = words(raw).filter((word) => {
    const k = key(word);
    if (!k) return false;
    return !HONORIFICS.has(k) && !STRIPPABLE_BRAND.has(k);
  });

  if (kept.length === 0) return null;
  return kept.join(" ");
}

/**
 * Whether a string reads as a person's name.
 *
 * Intentionally strict — every rule here exists to reject something real:
 * prose fragments, upload dates, channel brands, and surah names.
 */
export function looksLikePersonName(raw: string): boolean {
  if (HANDLE_LIKE.test(raw)) return false;

  const stripped = stripDecoration(raw);
  if (!stripped) return false;

  const parts = words(stripped);

  // Names are short. Anything longer is a sentence.
  if (parts.length === 0 || parts.length > 4) return false;

  for (const part of parts) {
    // Letters, apostrophes and hyphens only — digits mean it isn't a name.
    if (!/^[\p{L}][\p{L}'’.\-]*$/u.test(part)) return false;

    const k = key(part);
    if (!k) return false;
    if (FUNCTION_WORDS.has(k)) return false;
    if (BRAND_MARKERS.has(k)) return false;
    if (MONTHS.has(k)) return false;
  }

  const joined = parts.join(" ");
  if (joined.length < 3 || joined.length > 40) return false;

  // Needs at least one substantial word; "A B C" isn't a name.
  if (!parts.some((p) => p.replace(/[^\p{L}]/gu, "").length >= 3)) return false;

  // A bare surah name names the recitation, not a person.
  if (matchSurahName(joined)) return false;

  return true;
}

/** Comparable form of a name: lowercase, no honorifics, no punctuation. */
function normalizeName(name: string): string[] {
  const stripped = stripDecoration(name) ?? name;
  return words(stripped)
    .map(key)
    .filter((w) => w.length >= 2);
}

/**
 * Whether two name tokens are the same word.
 *
 * Transliteration is inconsistent — Alafasy/Alafasi, Abdulbasit/Abdul-Basit —
 * so exact equality would create near-duplicate profiles, which is precisely
 * what this matching exists to prevent. Tolerance scales with length so short
 * tokens (Ali/Adi) still have to match exactly.
 */
function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;

  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  if (Math.abs(a.length - b.length) > 2) return false;

  return levenshtein(a, b) <= (shorter <= 6 ? 1 : 2);
}

/**
 * Finds an existing reciter that plausibly *is* this person.
 *
 * Matching is on token overlap rather than string equality, so "Adeeb Bari"
 * resolves to a stored "Qari Adeeb Bari" instead of creating a near-duplicate.
 * Requires every token of the shorter name to appear in the longer one, which
 * keeps "Ahmad Ali" from matching "Ahmad Hassan".
 */
export function matchExistingReciter(
  name: string,
  known: KnownReciter[],
): KnownReciter | null {
  const candidate = normalizeName(name);
  if (candidate.length === 0) return null;

  const hits: { reciter: KnownReciter; overlap: number }[] = [];

  for (const reciter of known) {
    const existing = normalizeName(reciter.name);
    if (existing.length === 0) continue;

    const [shorter, longer] =
      candidate.length <= existing.length
        ? [candidate, existing]
        : [existing, candidate];

    // Token-wise: every part of the shorter name appears in the longer one.
    const contained = shorter.every((token) =>
      longer.some((other) => tokensMatch(token, other)),
    );

    // Spacing varies as much as spelling does — "Abdul Basit Abdul Samad" and
    // "Abdulbasit Abdulsamad" are the same person written two ways, and token
    // counts alone will never line them up. Comparing the names with the gaps
    // removed catches that, and the tight tolerance keeps unrelated names apart.
    const joinedA = candidate.join("");
    const joinedB = existing.join("");
    const joinedClose =
      Math.abs(joinedA.length - joinedB.length) <= 3 &&
      levenshtein(joinedA, joinedB) <= Math.max(2, Math.floor(joinedA.length / 8));

    if (!contained && !joinedClose) continue;

    hits.push({ reciter, overlap: Math.max(shorter.length, joinedClose ? 2 : 0) });
  }

  if (hits.length === 0) return null;

  // A one-word name ("Mishary") is weak evidence on its own — it's only safe
  // when exactly one reciter in the library could possibly be meant. With two
  // candidates there's no way to choose, so a new profile is the honest answer.
  if (candidate.length === 1 && hits.length > 1) return null;

  return hits.sort((a, b) => b.overlap - a.overlap)[0].reciter;
}

/**
 * Splits a title into fields. Only real separators count — a bare hyphen is
 * left alone because surah names contain them (Al-Mulk, Ya-Sin).
 */
function titleSegments(title: string): string[] {
  return title
    .split(/\s*[|｜,;·•]\s*|\s+[–—]\s+|\s+-\s+|\s+by\s+|\s+recited\s+by\s+|\s+read\s+by\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type ExtractInput = {
  title?: string | null;
  /** Channel / uploader name. */
  channel?: string | null;
  knownReciters?: KnownReciter[];
  /**
   * Whether anything about this video says it's a recitation.
   *
   * Gates the channel fallback only. A channel name reads as a person quite
   * easily — "Blender" passes every name test there is — so without some
   * signal that the content is Quranic, naming a reciter from it is a guess.
   * Defaults to true so the function stays usable standalone.
   */
  looksQuranic?: boolean;
};

/**
 * Best guess at the reciter, or null.
 *
 * Priority: a clean name in the title, then the channel if it reads as a person
 * rather than a brand. Anything else yields null and the field stays empty.
 */
export function extractReciter(input: ExtractInput): ReciterGuess | null {
  const known = input.knownReciters ?? [];

  const resolve = (
    name: string,
    source: "title" | "channel",
  ): ReciterGuess => {
    const existing = matchExistingReciter(name, known);
    if (existing) {
      return { name: existing.name, source: "existing", existingId: existing.id };
    }
    return { name: stripDecoration(name) ?? name, source, existingId: null };
  };

  // (a) The title, when a field of it reads cleanly as a name. An
  // auto-generated "Video by <handle>" title names the uploader, so it's
  // skipped rather than mined for a name.
  const title = (input.title ?? "").trim();
  if (title && !PLACEHOLDER_TITLE.test(title)) {
    for (const segment of titleSegments(title)) {
      // Skip fields describing the passage rather than the person.
      if (SURAH_KEYWORD.test(segment)) continue;
      if (/\d/.test(segment)) continue;
      if (!looksLikePersonName(segment)) continue;
      return resolve(segment, "title");
    }
  }

  // (b) The channel, only if it isn't a brand — and only when something marks
  // this as a recitation in the first place.
  const channel = (input.channel ?? "").trim();
  if (input.looksQuranic !== false && channel && looksLikePersonName(channel)) {
    return resolve(channel, "channel");
  }

  // (c) Nothing trustworthy — leave it blank.
  return null;
}
