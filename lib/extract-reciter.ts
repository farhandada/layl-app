/**
 * Working out a reciter's name from a video's metadata.
 *
 * The governing rule is that a blank field beats a wrong one. The user can pick
 * from a dropdown in a second; a bogus name silently creates a junk reciter
 * profile that then has to be found and cleaned up.
 *
 * Names are read from three places, in descending order of trust: the title,
 * the channel, and — only ever as a suggestion the user has to accept — the
 * description.
 *
 * Descriptions were excluded outright for a long time, because scanning them
 * for names produced clauses like "VRIC on their channel on March th": a
 * sentence fragment with the digits stripped out. Two things changed. The read
 * is now anchored on an honorific ("Qari <Name>") instead of hunting for the
 * longest phrase, which is the specific mistake that produced that fragment.
 * And a description-sourced name never fills the field on its own — it is
 * offered as "Detected: <name>" and applied only on a tap, so a bad read costs
 * a dismissal rather than a junk profile. The confirm step is what makes the
 * weaker source safe to consult at all.
 *
 * The honorific is the one field here that *is* taken from metadata by design,
 * and it rides along with whichever name won rather than being looked for
 * separately — see `ReciterGuess.honorific`. Everything above about names still
 * holds: a title is only ever as trustworthy as the name it was attached to.
 */
import { levenshtein } from "@/lib/arabic";
import { canonicalHonorific, honorificInFrontOf } from "@/lib/honorifics";
import { reciterAlsoKnownAs } from "@/lib/reciter-aliases";
import { matchSurahName, readsAsProse } from "@/lib/surah-match";

export type KnownReciter = { id: string; name: string };

/** Which text the name was read out of. */
export type ReciterSource = "title" | "channel" | "description";

export type ReciterGuess = {
  /** The name to use — an existing reciter's exact name when one matched. */
  name: string;
  /**
   * The title the source used to address this person, canonically spelled, or
   * null when it didn't use one.
   *
   * Read only from directly in front of the name that was actually taken — see
   * `honorificInFrontOf`. This is the one thing here that is inferred from
   * metadata by design rather than in spite of it: a caption writing "Sheikh
   * Fulan" is stating how he is addressed, not being guessed at. It still never
   * reaches the database without a tap, because the only write path that
   * consults it is the creation of a new reciter, and creating one already
   * costs a confirmation.
   */
  honorific: string | null;
  /** Where it came from, for explaining the guess. */
  source: ReciterSource;
  /** Set when this resolved to a reciter already in the library. */
  existingId: string | null;
  /**
   * Whether the user has to approve this before it fills the field.
   *
   * False in exactly one case: a name from the title or channel that resolved
   * to a reciter already in the library. Nothing new gets created and the
   * source is one this file has always trusted, so it selects itself as it
   * always has.
   *
   * Everything else is a suggestion. A name with no match would create a
   * profile, and auto-creating profiles from a guess is what filled the
   * database with junk originally; a name out of a description is a weak read
   * even when it lands on someone real, because the text may only be
   * mentioning them in passing rather than naming who is reciting.
   */
  needsConfirmation: boolean;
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

/**
 * Occasions and hype that sit between a reciter's name and the passage.
 *
 * Separate from FUNCTION_WORDS because of where they appear: these are what a
 * title puts *around* a name ("NEW <name> BREATHTAKING Tarawih 2026 Surah
 * Taha"), so they double as the boundaries that isolate one — see nameRuns.
 *
 * Occasions that are also given names — Ramadan, Eid — are deliberately absent,
 * and the omission is load-bearing. looksLikePersonName consults this set
 * before the library is ever searched, so listing "ramadan" would not merely
 * skip a guess: a reciter actually called Ramadan could never be matched again,
 * even once you had added him by hand. Every word kept here is one nobody is
 * named, which is what makes rejecting it safe.
 */
const OCCASION_WORDS = new Set([
  "tarawih", "taraweeh", "taraweh", "qiyam", "qiyaam", "witr", "witir",
  "jumuah", "night", "nights",
  "breathtaking", "stunning", "incredible", "moving", "mashallah",
  "masha", "subhanallah", "debut", "exclusive", "viral", "trending",
]);

/** A segment saying this is describing the recitation, not the reciter. */
const SURAH_KEYWORD = /\b(surah?|surat|sura|chapter|juz|para|ayah?|ayat|verses?)\b/i;

/** The same keywords as whole words, for walking a segment token by token. */
const SURAH_WORD = /^(surah?|surat|sura|chapter|juz|para|ayah?|ayat|verses?)$/i;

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
    // A title fused to its article — "Ash-Shaykh" — is one token here and so
    // matches neither "ash" nor "shaykh" in the set below. lib/honorifics.ts
    // already knows how to take an article off a title, and asking it is what
    // keeps the two files agreeing on what a title is; without this the name
    // "Ash-Shaykh Ahmad Nufais" reaches the field with its title still on.
    if (canonicalHonorific(word)) return false;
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
    if (OCCASION_WORDS.has(k)) return false;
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
 * How strongly two normalized names are the same person, or null if they
 * aren't. Requires every token of the shorter name to appear in the longer
 * one, which keeps "Ahmad Ali" from matching "Ahmad Hassan".
 */
function nameOverlap(candidate: string[], existing: string[]): number | null {
  if (existing.length === 0) return null;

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

  if (!contained && !joinedClose) return null;
  return Math.max(shorter.length, joinedClose ? 2 : 0);
}

/**
 * Finds an existing reciter that plausibly *is* this person.
 *
 * Matching is on token overlap rather than string equality, so "Adeeb Bari"
 * resolves to a stored "Qari Adeeb Bari" instead of creating a near-duplicate.
 * Each of a reciter's spellings is tried (`nameOverlap`).
 */
export function matchExistingReciter(
  name: string,
  known: KnownReciter[],
): KnownReciter | null {
  const candidate = normalizeName(name);
  if (candidate.length === 0) return null;

  const hits: { reciter: KnownReciter; overlap: number }[] = [];

  for (const reciter of known) {
    // The stored name and the other spellings in wide use for the same man
    // (lib/reciter-aliases.ts). A rename to the correct spelling must not
    // stop the old one resolving: Maher Al Meaqli became Maher Al-Muaiqly
    // (Dec 1 2026), and a real reel tags him "@maher_almeaqli", which the
    // new spelling alone sits three edits from. Only ever an existing reciter
    // is matched this way, never a name taken from an alias. A one-word
    // alias ("Jibril", "Muaiqli") is search's alone: as a name it would be
    // contained in any "Jibril <surname>" and claim a stranger.
    let best: number | null = null;
    const spellings = [
      normalizeName(reciter.name),
      ...reciterAlsoKnownAs(reciter.name).map(normalizeName).filter((s) => s.length >= 2),
    ];
    for (const spelling of spellings) {
      const overlap = nameOverlap(candidate, spelling);
      if (overlap !== null && (best === null || overlap > best)) best = overlap;
    }
    if (best !== null) hits.push({ reciter, overlap: best });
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

/**
 * Name-shaped runs inside one title segment.
 *
 * The strict pass throws a whole segment away when it names a surah or carries
 * a year, which is why "NEW Abdullah Abualnaja BREATHTAKING Tarawih 2026 Surah
 * Taha" yielded nothing at all: the reciter is right there, with no punctuation
 * anywhere for titleSegments to split on. This walks the segment instead and
 * returns the longest stretches of words that could still belong to a name,
 * cutting at every word that couldn't.
 *
 * A surah name is only cut when the word "Surah" introduces it. Reciters are
 * named Ibrahim, Yusuf and Maryam often enough that dropping bare matches would
 * eat the very name this is trying to recover — the same reasoning behind
 * `anchored` in lib/surah-match.ts.
 */
function nameRuns(segment: string): string[] {
  const tokens = words(segment);
  const runs: string[] = [];
  let current: string[] = [];

  const flush = () => {
    if (current.length > 0) runs.push(current.join(" "));
    current = [];
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // Trailing punctuation is the title's, not the name's — "Abdullah
    // Abualnaja!" must still read as a name. Stripped at the edges only, so the
    // hyphen in Al-Dosari and the apostrophe in An'am survive.
    const cleaned = token.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const k = key(cleaned);

    if (SURAH_WORD.test(cleaned.replace(/[^\p{L}]/gu, ""))) {
      flush();
      // Consume the name it announces, two-word form first ("Adh Dhariyat"),
      // mirroring how surah-match reads an announced name.
      if (i + 2 < tokens.length && matchSurahName(tokens[i + 1] + tokens[i + 2])) {
        i += 2;
      } else if (i + 1 < tokens.length && matchSurahName(tokens[i + 1])) {
        i += 1;
      }
      continue;
    }

    // A word with no Latin letters at all (Arabic script, Arabic-Indic digits)
    // ends the run: it can't be compared against any of the word lists here.
    // The digit test reads the original token, so "Tarawih2026" still cuts.
    if (
      !k ||
      /\d/.test(token) ||
      FUNCTION_WORDS.has(k) ||
      BRAND_MARKERS.has(k) ||
      OCCASION_WORDS.has(k) ||
      MONTHS.has(k) ||
      STRIPPABLE_BRAND.has(k)
    ) {
      flush();
      continue;
    }

    current.push(cleaned);
  }

  flush();

  // Honorifics stay inside a run — stripDecoration removes them later, and
  // their presence is evidence a name follows rather than noise.
  return runs;
}

/**
 * Honorifics and phrases whose job is to introduce a name.
 *
 * Anchoring on these is what separates this from the description scanning that
 * was removed: nothing goes looking for "the name in this text", it only reads
 * what directly follows a word that precedes one by definition.
 */
const NAME_ANCHOR =
  /\b(?:recited\s+by|recitation\s+by|read\s+by|qari|qaari|sheikh|shaikh|shaykh|sheik|ustadh|ustaz|imam|hafiz|hafidh|mufti|maulana|molana|moulana)\b[\s:.\-–—]*/i;

/**
 * The name introduced by an honorific in a description, and that honorific.
 *
 * Capitalisation decides where the name ends. English prose drops to lowercase
 * the moment the name is over — "Qari Abdullah Abualnaja a young rising quran
 * reciter" — so taking only the capitalised run is what stops this running on
 * into the sentence. That is also why the anchor is matched case-insensitively
 * but the name that follows it is not.
 *
 * The honorific is returned separately rather than left on the front of the
 * name because the anchor is consumed to find the name at all: by the time
 * there is a name here, the title that introduced it is no longer attached to
 * it, so `honorificInFrontOf` would find nothing. Null for the anchors that are
 * phrases rather than titles — "recited by" says who, not how they're
 * addressed.
 */
function nameAfterAnchor(
  description: string,
): { name: string; honorific: string | null } | null {
  // Links first: a URL's path splits into capitalised-looking words often
  // enough to be read as a name.
  const prose = description.replace(/https?:\/\/\S+/g, " ");

  const anchor = NAME_ANCHOR.exec(prose);
  if (!anchor) return null;

  const rest = prose.slice(anchor.index + anchor[0].length);
  const capitalised = /^(?:[\p{Lu}][\p{L}'’.\-]*(?:\s+|$)){1,4}/u.exec(rest);
  if (!capitalised) return null;

  const name = capitalised[0].trim();
  if (!looksLikePersonName(name)) return null;

  return {
    // Two shapes of anchor, and both can carry a title. When the anchor *is*
    // one ("Qari Fulan") it was consumed to find the name and has to be read
    // back off the anchor itself; when it's a phrase ("recited by Sheikh
    // Fulan") the title is still sitting on the front of the name.
    name,
    honorific: canonicalHonorific(anchor[0]) ?? honorificInFrontOf(name),
  };
}

export type ExtractInput = {
  title?: string | null;
  /** Channel / uploader name. */
  channel?: string | null;
  /**
   * Video description / post caption. Read last and only through an honorific
   * anchor, and anything found here always comes back needing confirmation.
   */
  description?: string | null;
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
 * Priority runs strongest source first: a clean field of the title, then a name
 * salvaged from inside a busier field of it, then the channel if it reads as a
 * person rather than a brand, then an honorific-anchored name in the
 * description. Anything else yields null and the field stays empty.
 *
 * Only the first two of those can fill the field unprompted, and then only by
 * selecting a reciter who already exists — see `needsConfirmation`.
 */
/**
 * The first @mention that reads as a reciter already in the library, with the
 * honorific in front of it if there is one.
 *
 * Two words at least once the separators are taken out: `matchExistingReciter`
 * accepts a name whose every word appears in the stored one, so a one-word
 * handle like "@ahmad" would match whoever in the library is called Ahmad.
 */
function taggedReciter(
  text: string,
  known: KnownReciter[],
): { reciter: KnownReciter; honorific: string | null } | null {
  for (const mention of text.matchAll(/@([A-Za-z0-9_.]{3,40})/g)) {
    const name = mention[1].replace(/[_.]+/g, " ").trim();
    if (name.split(/\s+/).length < 2) continue;
    const reciter = matchExistingReciter(name, known);
    if (!reciter) continue;
    const before = text.slice(0, mention.index).trim().split(/\s+/).pop() ?? "";
    return { reciter, honorific: canonicalHonorific(before) };
  }
  return null;
}

export function extractReciter(input: ExtractInput): ReciterGuess | null {
  const known = input.knownReciters ?? [];

  /**
   * `honorific` defaults to whatever sat in front of the name as the source
   * wrote it, which is why the raw string is passed in here rather than a
   * pre-cleaned one. The description path overrides it, having consumed its
   * title as the anchor.
   */
  const resolve = (
    name: string,
    source: ReciterSource,
    honorific: string | null = honorificInFrontOf(name),
  ): ReciterGuess => {
    const existing = matchExistingReciter(name, known);
    if (existing) {
      return {
        name: existing.name,
        honorific,
        source,
        existingId: existing.id,
        needsConfirmation: source === "description",
      };
    }
    return {
      name: stripDecoration(name) ?? name,
      honorific,
      source,
      existingId: null,
      needsConfirmation: true,
    };
  };

  // An auto-generated "Video by <handle>" title names the uploader, so it is
  // skipped rather than mined for a name.
  const title = (input.title ?? "").trim();
  const segments =
    title && !PLACEHOLDER_TITLE.test(title) ? titleSegments(title) : [];

  // (0) A name the title itself introduces with an honorific. Ahead of the
  // field heuristics because it is the stronger evidence and they are built
  // for a different kind of title: "Name | Surah" off a recitation channel,
  // where a field *is* a name. A clip's caption is a sentence, and read field
  // by field it offered "real" for "This is real: imam from Bangladesh…" and
  // "Salatul Fajr Athan" for "Salatul Fajr Athan in Masjid Nabawi by Sheikh
  // Hassan Khashuqji" — both real TikTok captions, the second with the
  // reciter named in it and passed over.
  if (title && !PLACEHOLDER_TITLE.test(title)) {
    const anchored = nameAfterAnchor(title);
    if (anchored) return resolve(anchored.name, "title", anchored.honorific);
  }

  // A sentence is not a row of fields, and nothing below may read a name out
  // of one — only the honorific above could, and it has had its turn. Told
  // apart by its small words: "NEW Abdullah Abualnaja BREATHTAKING Tarawih
  // 2026" is a row of keywords with a name in it and has none, while "Good way
  // to find where your local imam is reciting from" has six.
  const isSentence = readsAsProse(title);

  // (a) A field of the title that reads cleanly as a name on its own.
  for (const segment of isSentence ? [] : segments) {
    // Skip fields describing the passage rather than the person.
    if (SURAH_KEYWORD.test(segment)) continue;
    if (/\d/.test(segment)) continue;
    if (!looksLikePersonName(segment)) continue;
    return resolve(segment, "title");
  }

  // (b) A name inside a field that (a) had to reject wholesale. Runs as a
  // second pass rather than in place of the first so that a title with a clean
  // field still resolves from it, unchanged.
  for (const segment of isSentence ? [] : segments) {
    for (const run of nameRuns(segment)) {
      // Two words minimum here, unlike (a). A lone word plucked out of the
      // middle of a hype title is thin evidence — "NEW Abdullah BREATHTAKING"
      // would otherwise offer to create a reciter called Abdullah.
      if (words(run).length < 2) continue;
      if (!looksLikePersonName(run)) continue;
      return resolve(run, "title");
    }
  }

  // (c) The channel, only if it isn't a brand — and only when something marks
  // this as a recitation in the first place.
  const channel = (input.channel ?? "").trim();
  if (input.looksQuranic !== false && channel && looksLikePersonName(channel)) {
    return resolve(channel, "channel");
  }

  // (d) The description, read only through an honorific. Last because it is the
  // weakest source, and gated on the same Quranic signal as the channel: an
  // "Imam" in unrelated prose is not a reciter.
  const description = (input.description ?? "").trim();
  if (input.looksQuranic !== false && description) {
    // A reciter the caption tags, when the tag is someone already in the
    // library. Reels credit the reciter this way more often than by name —
    // "Qari @abdullah_abualnaja" was the whole caption of one — and the tag
    // was being thrown away with the hashtags. Only ever an existing reciter:
    // a handle is not a name, and "@quran.daily_" must not become a profile.
    const tagged = taggedReciter(description, known);
    if (tagged) {
      return {
        name: tagged.reciter.name,
        honorific: tagged.honorific,
        source: "description",
        existingId: tagged.reciter.id,
        needsConfirmation: true,
      };
    }

    const anchored = nameAfterAnchor(description);
    if (anchored) {
      return resolve(anchored.name, "description", anchored.honorific);
    }
  }

  // (e) Nothing trustworthy — leave it blank.
  return null;
}
