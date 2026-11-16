/**
 * Pulls the surah and ayah range out of a video's title and caption.
 *
 *   "Surah Ikhlas, Ayah 1-3"  ->  surah 112, ayah 1–3
 *
 * Reciter names are deliberately NOT handled here — see lib/extract-reciter.ts.
 * Scanning a description for a person's name produced sentence fragments like
 * "VRIC on their channel on March th", so name extraction now works from the
 * title and channel only. Descriptions remain fine for the surah, because that
 * search is anchored on keywords rather than picking the longest phrase.
 */
import { findAllSurahsInText, readsAsProse, surahByNumber } from "@/lib/surah-match";

/** One surah named in the source, with any ayah range stated alongside it. */
export type SurahCandidate = {
  number: number;
  name: string;
  ayahStart: number | null;
  ayahEnd: number | null;
};

export type ParsedTitle = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  /**
   * Every surah named in the source. More than one means the upload spans
   * several, and the fields above are deliberately left blank rather than
   * guessing which one the entry represents.
   */
  candidates: SurahCandidate[];
  /** Dev-facing account of what matched, surfaced in the probe response. */
  trace: {
    surah: string;
    ayah: string;
  };
};

/**
 * A lone endpoint means a single ayah; a reversed range is corrected rather
 * than rejected, since it's almost always a typo in the source title.
 */
export function normalizeAyahRange(
  start: number | null | undefined,
  end: number | null | undefined,
): { ayahStart: number | null; ayahEnd: number | null } {
  if (start == null && end == null) return { ayahStart: null, ayahEnd: null };

  const a = start ?? end ?? null;
  const b = end ?? start ?? null;
  if (a === null || b === null) return { ayahStart: null, ayahEnd: null };

  return { ayahStart: Math.min(a, b), ayahEnd: Math.max(a, b) };
}

const AYAH_WORD = String.raw`(?:ayah?s?|ayat|aayah?|aayat|ayaat|verses?|v)`;
const DASH = String.raw`(?:\s*(?:-|–|—|to|through|until|till)\s*)`;

/**
 * Marks text as being about the Qur'an, which unlocks English surah names
 * ("Cave", "Light"). Without that gate, everyday words like "time" (Al-Asr)
 * tag unrelated videos.
 */
const QURANIC_CONTEXT =
  /\b(qur[’']?an|quraan|qoran|koran|recit|tilaw|surah?|surat|sura|ayah?|ayat|aayah|verse|juz|tajweed|tajwid|qari|sheikh|shaykh|imam|hafiz)/i;

/** Whether any text here suggests the video is a recitation at all. */
export function hasQuranicContext(...texts: (string | null | undefined)[]): boolean {
  return QURANIC_CONTEXT.test(texts.filter(Boolean).join(" "));
}

/**
 * Titles that carry no information.
 *
 * Instagram gives every reel a title of "Video by <handle>" and puts the real
 * caption in the description, so the title alone is worthless there.
 */
const PLACEHOLDER_TITLE = /^\s*(video|reel|post|photo|clip)\s+by\s+\S+\s*$/i;

/** Strips URLs, #hashtags and @mentions, which otherwise pollute matching. */
function sanitize(text: string): string {
  return text
    // Arabic-Indic digits as ASCII, so "سورة الملك ١-١٠" reads its range with
    // the same patterns as "Surah Al-Mulk 1-10".
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#＃@][\p{L}\p{N}_.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type AyahHit = {
  start: number;
  end: number;
  /** Set when the text used `25:71-73`, which names the surah too. */
  surahFromColon: number | null;
  /** Which pattern produced this, for the debug trace. */
  via: string;
};

/**
 * Finds an ayah range from an explicit numeric pattern, or null.
 *
 * Only unambiguous forms count — a bare number floating in a title is far more
 * likely to be a view count, a year or a part number than an ayah, so it is
 * ignored. Ordered most-specific first so `2:255-256` isn't read as just `255`.
 */
export function findAyah(text: string): AyahHit | null {
  // 25:71-73
  let m = new RegExp(
    String.raw`(\d{1,3})\s*[:：]\s*(\d{1,3})${DASH}(\d{1,3})`,
    "i",
  ).exec(text);
  if (m) {
    return {
      surahFromColon: Number(m[1]),
      start: Number(m[2]),
      end: Number(m[3]),
      via: "surah:ayah-ayah",
    };
  }

  // 112:1
  m = /(\d{1,3})\s*[:：]\s*(\d{1,3})/.exec(text);
  if (m) {
    return {
      surahFromColon: Number(m[1]),
      start: Number(m[2]),
      end: Number(m[2]),
      via: "surah:ayah",
    };
  }

  // "Ayah 1-20", "verses 5 to 10", and crucially "Ayah 1 - Ayah 45".
  //
  // The trailing word is optional but must be allowed: writing the unit twice
  // is completely normal, and without it this pattern failed and execution fell
  // through to the single-ayah case below — which matched just "Ayah 1" and
  // reported a 45-ayah recitation as ayah 1 to 1.
  m = new RegExp(
    String.raw`${AYAH_WORD}\.?\s*(\d{1,3})${DASH}(?:${AYAH_WORD}\.?\s*)?(\d{1,3})`,
    "i",
  ).exec(text);
  if (m) {
    return {
      surahFromColon: null,
      start: Number(m[1]),
      end: Number(m[2]),
      via: "ayah N-M",
    };
  }

  // "Ayah 255" — a genuine single ayah.
  m = new RegExp(String.raw`${AYAH_WORD}\.?\s*(\d{1,3})`, "i").exec(text);
  if (m) {
    return {
      surahFromColon: null,
      start: Number(m[1]),
      end: Number(m[1]),
      via: "ayah N",
    };
  }

  return null;
}

/**
 * A range written straight after the surah name, with no "ayah" to announce it
 * — "Surah Al-Ma'idah (20–26)", "Surah An-Nas 1-6".
 *
 * Deliberately not part of findAyah, and only ever run on the slice that
 * *begins* at a surah mention: the position is the whole of its justification.
 * A bare "20–26" loose in a title is as likely to be a date, a part number or a
 * bitrate, which is why findAyah insists on "ayah" or a colon. Sitting directly
 * behind a surah name, it usually has only one reading — and that is how most
 * recitation uploads write the range, so without this they arrive with the
 * surah known and the range blank.
 *
 * Two patterns rather than one with the brackets made optional, because that
 * shortcut reads "Surah Al-Kahf (Part 1-2)" as ayah 1–2: with the brackets
 * optional, the leading `[^\d]` run happily swallows "(Part " on its way to the
 * digits.
 *
 * - Bracketed, anywhere in the mention's neighbourhood, provided no other
 *   number comes first: the brackets are doing the work of saying "this number
 *   belongs to that name".
 * - Bare, only when *nothing but punctuation* stands between the end of the
 *   name and the first digit. Nothing else is strong enough — "Al-Kahf Part
 *   1-2" and "Ya-Sin full recitation 1-83" are both about the whole surah, and
 *   any rule loose enough to admit an intervening word admits those too.
 *
 * Both endpoints are always required. A lone "Surah Al-Kahf 2" is a part number
 * or the surah's own number far more often than it is ayah 2, and blank beats
 * a guess. What survives as a known false positive is a genuine "part 2-3"
 * written with no word at all: rare, and accepted deliberately as the price of
 * reading the far more common bare range.
 */
const BRACKETED_RANGE = new RegExp(
  String.raw`^[^\d]{0,40}[(\[]\s*(\d{1,3})${DASH}(\d{1,3})\s*[)\]]`,
);
const BARE_RANGE = new RegExp(
  String.raw`^[\s,|:.\-–—]*(\d{1,3})${DASH}(\d{1,3})`,
);

/**
 * @param slice   the text from the start of the surah mention onwards
 * @param nameEnd how far into `slice` the mention itself runs
 */
function rangeAfterSurah(slice: string, nameEnd: number): AyahHit | null {
  const m =
    BRACKETED_RANGE.exec(slice) ?? BARE_RANGE.exec(slice.slice(nameEnd));
  if (!m) return null;

  return {
    surahFromColon: null,
    start: Number(m[1]),
    end: Number(m[2]),
    via: "range stated after the surah name",
  };
}

/**
 * Whether a caption says anything once its hashtags, mentions and links are
 * taken away — that is, whether it can stand as a track's title.
 *
 * Most short clips are captioned in hashtags alone: of thirteen real TikTok
 * clips, seven were nothing else ("#تلاوة_مؤثرة #المدينة_المنورة #قرآن"), and
 * every one of those became a track's title, in a library whose titles are
 * otherwise surah names. A track should be called what it is, so a caption
 * with no words of its own gives way to the surah the recitation was
 * identified as. One that does say something is left alone: "A humble
 * recitation of Sheikh Abdullah Al-Juhani" is somebody's title, and nobody
 * asked for it to be replaced.
 *
 * Two words, not one: a lone leftover is nearly always an emoji's neighbour
 * or a stray "Quran", not a title.
 */
export function captionIsATitle(caption: string | null | undefined): boolean {
  const clean = sanitize(caption ?? "");
  if (!clean || PLACEHOLDER_TITLE.test(clean)) return false;
  const words = clean.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.length >= 2;
}

export function parseTitle(
  title: string,
  /** Post caption / video description — where Instagram keeps the real text. */
  description?: string | null,
): ParsedTitle {
  const cleanTitle = sanitize(title ?? "");
  const cleanDescription = sanitize(description ?? "");

  // A placeholder title ("Video by handle") carries nothing, so the caption
  // leads. Otherwise the title leads and the caption is the fallback.
  const titleIsUseless = !cleanTitle || PLACEHOLDER_TITLE.test(cleanTitle);
  const texts = (
    titleIsUseless
      ? [cleanDescription, cleanTitle]
      : [cleanTitle, cleanDescription]
  ).filter(Boolean);

  // English surah names are only trusted when the text is clearly Quranic.
  const allowEnglishNames = QURANIC_CONTEXT.test(texts.join(" "));

  // Collect every surah named across both sources, each with whatever ayah
  // range sits beside it.
  // Merged across sources rather than first-wins: a title commonly lists the
  // surahs bare ("Surah Qaf + Surah Adh-Dhariyat") while the description
  // carries the ranges, so stopping at the first mention loses them.
  const byNumber = new Map<number, SurahCandidate>();

  for (const text of texts) {
    // In prose, only a surah somebody announced ("Surah Ad-Duha") is a
    // mention of one. A caption that quotes the translation is full of the
    // words surahs are named for, and none of them is a label.
    const found = findAllSurahsInText(text, { allowEnglishNames });
    const occurrences = readsAsProse(text) ? found.filter((o) => o.anchored) : found;

    occurrences.forEach((occurrence, i) => {
      // A range is looked for only between this surah and the next one named,
      // so "Surah Qaf, Ayah 1-45 + Surah Adh-Dhariyat, Ayah 1-30" gives each
      // its own instead of applying the first to both. Sliced from the raw
      // text so the punctuation a range depends on survives.
      const until = occurrences[i + 1]?.charIndex ?? text.length;
      const slice = text.slice(occurrence.charIndex, until);
      // The explicit forms win; the looser one only answers when they found
      // nothing, so "Ayah 1-45" is never reinterpreted by the weaker rule.
      const range =
        findAyah(slice) ??
        rangeAfterSurah(slice, occurrence.endIndex - occurrence.charIndex);
      const { ayahStart, ayahEnd } = normalizeAyahRange(
        range?.start ?? null,
        range?.end ?? null,
      );

      const existing = byNumber.get(occurrence.number);
      if (!existing) {
        byNumber.set(occurrence.number, {
          number: occurrence.number,
          name: occurrence.name,
          ayahStart,
          ayahEnd,
        });
        return;
      }

      // Keep the first mention's position in the list, but fill in a range
      // once some source states one.
      if (existing.ayahStart === null && ayahStart !== null) {
        existing.ayahStart = ayahStart;
        existing.ayahEnd = ayahEnd;
      }
    });
  }

  const candidates: SurahCandidate[] = [...byNumber.values()];

  // A range written without naming a surah, e.g. a bare "Ayah 1-20".
  const looseAyah = texts.map(findAyah).find(Boolean) ?? null;
  const fromColon =
    looseAyah?.surahFromColon != null
      ? surahByNumber(looseAyah.surahFromColon)
      : null;

  if (candidates.length === 0 && fromColon) {
    const { ayahStart, ayahEnd } = normalizeAyahRange(
      looseAyah?.start ?? null,
      looseAyah?.end ?? null,
    );
    candidates.push({
      number: fromColon.number,
      name: fromColon.name,
      ayahStart,
      ayahEnd,
    });
  }

  // Exactly one surah is unambiguous and fills the form. Several means the
  // upload spans more than one, and choosing silently would mislabel it — the
  // caller surfaces the choice instead.
  const only = candidates.length === 1 ? candidates[0] : null;

  // Fall back to a loose range only when the single surah didn't carry one.
  const looseRange =
    only && only.ayahStart === null && looseAyah
      ? normalizeAyahRange(looseAyah.start, looseAyah.end)
      : null;

  const ayahStart = only?.ayahStart ?? looseRange?.ayahStart ?? null;
  const ayahEnd = only?.ayahEnd ?? looseRange?.ayahEnd ?? null;

  return {
    surahNumber: only?.number ?? null,
    surahName: only?.name ?? null,
    ayahStart,
    ayahEnd,
    candidates,
    trace: {
      surah:
        candidates.length === 0
          ? "no match"
          : candidates.length === 1
            ? `single match: ${only!.number} ${only!.name}`
            : `AMBIGUOUS — ${candidates.length} surahs named (${candidates
                .map((c) => c.name)
                .join(", ")}); left blank for the user to choose`,
      ayah:
        ayahStart === null
          ? candidates.length > 1
            ? "no match (ambiguous: each surah has its own range)"
            : "no match"
          : `${ayahStart}-${ayahEnd} via ${
              only?.ayahStart !== null && only?.ayahStart !== undefined
                ? "range stated beside the surah"
                : (looseAyah?.via ?? "unknown")
            }`,
    },
  };
}
