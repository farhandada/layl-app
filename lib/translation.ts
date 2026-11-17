import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * An English meaning for each ayah, shown under the Arabic in Follow along
 * when switched on.
 *
 * Saheeh International, chosen by the user in Nov 2026 as the most readable.
 * From Tanzil.net (the same source as data/quran-uthmani.txt), vendored at
 * data/translation-en-sahih.txt with Tanzil's own note kept at the end of
 * the file, which is their condition for non-commercial use. Format is
 * `surah|ayah|text`, 6,236 lines. Read once and kept, like the corpus.
 */
let cache: Map<string, string> | null = null;

function load(): Map<string, string> {
  if (cache) return cache;
  const file = path.join(process.cwd(), "data", "translation-en-sahih.txt");
  const map = new Map<string, string>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^(\d+)\|(\d+)\|(.*)$/);
    if (m) map.set(`${m[1]}:${m[2]}`, m[3].trim());
  }
  cache = map;
  return map;
}

/**
 * The meaning of `surah:ayah`. Ayah 0 is the Basmala line (see
 * lib/ayah-timeline.ts), whose meaning is Al-Fatihah's first ayah.
 */
export function translationOf(surah: number, ayah: number): string | null {
  return load().get(ayah === 0 ? "1:1" : `${surah}:${ayah}`) ?? null;
}
