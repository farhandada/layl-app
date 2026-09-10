// No "server-only" guard here on purpose: the node:fs import already keeps this
// off the client, and omitting it lets the matcher be exercised directly with
// tsx, which matters for tuning detection quality.
import { readFileSync } from "node:fs";
import path from "node:path";
import { arabicWords } from "@/lib/arabic";

/**
 * The Qur'an text, used as the reference for matching transcriptions and OCR.
 *
 * Tanzil.net Uthmani edition, vendored at data/quran-uthmani.txt (~1.3 MB,
 * 6,236 ayat) so nothing is fetched at runtime. Format is `surah|ayah|text`.
 */

export type Ayah = {
  surah: number;
  ayah: number;
  text: string;
  /** Normalised words, precomputed once — matching is hot. */
  words: string[];
};

let cache: Ayah[] | null = null;
let indexCache: Map<string, number[]> | null = null;
let bySurahCache: Map<number, Ayah[]> | null = null;

/**
 * The corpus grouped by surah.
 *
 * Boundary detection asks "how much of this text belongs to surah N?" for two
 * specific surahs, over and over; filtering all 6,236 ayat each time is the
 * whole cost of that pass.
 */
export function loadBySurah(): Map<number, Ayah[]> {
  if (bySurahCache) return bySurahCache;

  const grouped = new Map<number, Ayah[]>();
  for (const ayah of loadCorpus()) {
    const list = grouped.get(ayah.surah);
    if (list) list.push(ayah);
    else grouped.set(ayah.surah, [ayah]);
  }

  bySurahCache = grouped;
  return bySurahCache;
}

/**
 * word -> indices of ayat containing it, for words distinctive enough to be
 * worth indexing.
 *
 * Scoring all 6,236 ayat against every transcript is wasteful; this narrows the
 * field to ayat sharing an uncommon word. Words appearing in more than
 * `MAX_DOC_FREQUENCY` ayat (الله, من, في …) are skipped — they select almost
 * the whole corpus and cost more than they narrow.
 */
const MAX_DOC_FREQUENCY = 300;

export function loadIndex(): Map<string, number[]> {
  if (indexCache) return indexCache;

  const corpus = loadCorpus();
  const byWord = new Map<string, number[]>();

  corpus.forEach((ayah, i) => {
    // Dedupe within an ayah so repeated words don't add duplicate entries.
    for (const word of new Set(ayah.words)) {
      const list = byWord.get(word);
      if (list) list.push(i);
      else byWord.set(word, [i]);
    }
  });

  for (const [word, list] of byWord) {
    if (list.length > MAX_DOC_FREQUENCY) byWord.delete(word);
  }

  indexCache = byWord;
  return indexCache;
}

/**
 * Words of the Basmala, which this edition prepends to ayah 1.
 *
 * Tanzil stores 2:1 as "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ الٓمٓ" — the
 * Basmala runs into the first ayah of every surah rather than standing on its
 * own. That is a typesetting convention, not a claim that it is part of the
 * ayah: outside Al-Fatihah, where it *is* ayah 1, it isn't numbered.
 */
export const BASMALA_WORDS = 4;

/**
 * Whether this surah's ayah 1 carries the prepended Basmala.
 *
 * Al-Fatihah counts it as its own first ayah, so nothing is prepended there.
 * At-Tawbah is the one surah that opens without a Basmala at all.
 */
export function hasPrependedBasmala(surah: number): boolean {
  return surah !== 1 && surah !== 9;
}

/**
 * An ayah's own text, without the Basmala the edition prepends to ayah 1.
 *
 * Used wherever an ayah is shown or timed as itself — reading along, the
 * ayah's start time — and deliberately *not* applied to the stored corpus,
 * which detection and the recitation gate score against with thresholds
 * measured on the text as it stands.
 */
export function ayahOwnText(surah: number, ayah: number, text: string): string {
  if (ayah !== 1 || !hasPrependedBasmala(surah)) return text;
  return text.split(/\s+/).slice(BASMALA_WORDS).join(" ").trim() || text;
}

/**
 * The opening formula, as this edition writes it, or null where the surah has
 * none of its own.
 *
 * The complement of `ayahOwnText`: that returns the ayah without the Basmala,
 * this returns the Basmala without the ayah. Both exist because the formula is
 * genuinely a separate utterance — outside Al-Fatihah, where it *is* ayah 1,
 * it is recited before the surah and is not numbered. Reading along, it wants
 * its own line rather than being hidden or glued to the first ayah.
 */
export function basmalaText(surah: number): string | null {
  if (!hasPrependedBasmala(surah)) return null;
  const first = loadBySurah().get(surah)?.find((a) => a.ayah === 1);
  if (!first) return null;
  const words = first.text.split(/\s+/);
  return words.length > BASMALA_WORDS ? words.slice(0, BASMALA_WORDS).join(" ") : null;
}

export function loadCorpus(): Ayah[] {
  if (cache) return cache;

  const file = path.join(process.cwd(), "data", "quran-uthmani.txt");
  const raw = readFileSync(file, "utf8");

  const ayat: Ayah[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;

    const first = line.indexOf("|");
    const second = line.indexOf("|", first + 1);
    if (first < 0 || second < 0) continue;

    const surah = Number(line.slice(0, first));
    const ayah = Number(line.slice(first + 1, second));
    const text = line.slice(second + 1).trim();
    if (!Number.isInteger(surah) || !Number.isInteger(ayah) || !text) continue;

    ayat.push({ surah, ayah, text, words: arabicWords(text) });
  }

  if (ayat.length !== 6236) {
    // Loud rather than silent: a truncated corpus would quietly degrade every
    // detection rather than fail outright.
    console.warn(
      `Quran corpus has ${ayat.length} ayat, expected 6236 — detection may be unreliable.`,
    );
  }

  cache = ayat;
  return cache;
}
