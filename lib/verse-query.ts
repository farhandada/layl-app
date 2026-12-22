/**
 * Reading a typed search as one ayah: "2:255", "kahf 10", "surah 18 ayah 10",
 * "ayat al kursi", "maher 2:255", in Arabic or English digits.
 *
 * It only ever adds a section to what search already finds, so it can afford
 * to say null: anything it doesn't wholly understand is not a verse. "last 2
 * ayat of baqarah" read as Al-Baqarah 2 would be a wrong answer, and does
 * not happen because "last" is neither a surah nor a reciter.
 *
 * Free of Node and Prisma imports, for `pnpm test:search`.
 */
import { nameOf, queryTokens, scoreTrack } from "@/lib/search-match";
import { surahAlsoKnownAs } from "@/lib/surah-aliases";
import { ayahCount, SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";

export type VerseQuery = {
  surah: number;
  ayah: number;
  /** The words left over, matcher-ready: they must name the reciter. */
  reciter: string[];
};

const SURAHS = SURAH_NAMES.map((name, i) => ({
  surah: nameOf(name),
  surahArabic: nameOf(SURAH_NAMES_ARABIC[i] ?? ""),
  surahAlso: surahAlsoKnownAs(i + 1).map(nameOf),
  title: nameOf(name),
  reciter: nameOf(""),
  surahNumber: null,
}));

/** The one surah these words name, or null for none and for a tie. */
function surahNamed(tokens: string[], exactOnly: boolean): number | null {
  if (tokens.length === 0) return null;
  let best = 0;
  let at: number | null = null;
  SURAHS.forEach((s, i) => {
    const score = scoreTrack(tokens, s);
    if (score > best) [best, at] = [score, i + 1];
    else if (score === best) at = null;
  });
  return exactOnly && best < 3 * tokens.length ? null : at;
}

const valid = (surah: number, ayah: number, reciter: string[]): VerseQuery | null =>
  ayah >= 1 && ayah <= (ayahCount(surah) ?? 0) ? { surah, ayah, reciter } : null;

/** Words around a verse that name nothing. */
const FILLER = /(?<![\p{L}\p{M}])(?:ayahs?|ayats?|ayaat|ayah|aya|a?ayatul|ayatu|ayatal|ul|verses?|surah?|surat|of|from|آي[ةه]|آيات|اي[ةه]|سور[ةه])(?![\p{L}\p{M}])/giu;

export function parseVerse(query: string): VerseQuery | null {
  const q = query
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(FILLER, " ");
  if (/(?<!\p{L})(?:juzz?|jus|para|part|جزء)(?!\p{L})/iu.test(q)) return null;

  // Known by name to everyone who'd type it, and the only one: other named
  // passages are more than one ayah, or named differently by different people.
  const kursi = queryTokens(q);
  const named = kursi.findIndex((t) => /^(?:aiatul?)?kursi$|^كرسي$/.test(t) || /^ayatu?l?kursi$/.test(t));
  if (named >= 0) {
    const rest = kursi.filter((_, i) => i !== named);
    return rest.some((t) => /\d/.test(t)) ? null : valid(2, 255, rest);
  }

  // "2:255", and "2:285-286", which starts at its first.
  const pair = /(?<!\d)(\d{1,3})\s*[:.]\s*(\d{1,3})(?:\s*[-–]\s*\d{1,3})?(?!\d)/.exec(q);
  const rest = pair ? q.replace(pair[0], " ") : q.replace(/(\p{L}\s+\d{1,3})\s*[-–]\s*\d{1,3}(?!\d)/u, "$1");
  const tokens = queryTokens(rest);
  const numbers = tokens.filter((t) => /^\d+$/.test(t)).map(Number);
  const names = tokens.filter((t) => !/^\d+$/.test(t));

  if (pair) {
    if (numbers.length > 0) return null;
    const surah = Number(pair[1]);
    // "baqarah 2:255": the name said twice, not a reciter.
    return valid(surah, Number(pair[2]), surahNamed(names, true) === surah ? [] : names);
  }
  // "2 255", and "maher 2 255".
  if (numbers.length === 2) {
    return valid(numbers[0], numbers[1], surahNamed(names, true) === numbers[0] ? [] : names);
  }
  if (numbers.length !== 1) return null;

  const whole = surahNamed(names, false);
  if (whole) return valid(whole, numbers[0], []);
  // A surah and a reciter, either way round. Only on the surah's whole name:
  // half a word taken for a surah would throw the reciter's name away.
  for (let n = names.length - 1; n >= 1; n--) {
    for (const [mine, others] of [
      [names.slice(-n), names.slice(0, -n)],
      [names.slice(0, n), names.slice(n)],
    ]) {
      const surah = surahNamed(mine, true);
      if (surah) return valid(surah, numbers[0], others);
    }
  }
  return null;
}
