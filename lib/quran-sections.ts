/**
 * The Qur'an's ruku' sections (the ع marks in the mushaf): 556 passages, each
 * ending where its thought ends. The sleep timer stops only at one of these
 * ends (lib/sleep-stop.ts), so it never leaves a reciter on an ayah that needs
 * the next to be read rightly — "woe to those who pray" (107:4) without
 * 107:5. Al-Ma'un is a single section.
 *
 * The owner, Nov 30 2026: the minutes options must finish "at an ayah that's
 * permissible to finish at". Two ways were put to them: stop at any ayah end
 * except a list of ones where stopping changes the meaning — which would
 * need a scholarly list this project doesn't have, and one guessed would be
 * a wrong label — or wait for the end of a section, a published division
 * that is always a sound stop, at the cost of playing on a little longer
 * (a median of 10 ayat a section, 53 at most). They chose sections.
 *
 * Data: data/quran-sections.txt, from Tanzil's Quran Metadata (CC BY 3.0);
 * its header says where from. Checked when extracted: 556 sections, every
 * surah's count matching Tanzil's own and each surah starting one at ayah 1.
 *
 * Server only (node:fs), like lib/quran-corpus.ts: `/ayat` sends the phone
 * the ends for the surah it is playing.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

let cache: Map<number, number[]> | null = null;

/** surah → the ayah numbers that end a section, ascending; the last is the surah's last ayah. */
function load(): Map<number, number[]> {
  if (cache) return cache;
  const starts = new Map<number, number[]>();
  const raw = readFileSync(path.join(process.cwd(), "data", "quran-sections.txt"), "utf8");
  for (const line of raw.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [s, a] = line.split("|").map(Number);
    if (!Number.isInteger(s) || !Number.isInteger(a)) continue;
    const list = starts.get(s) ?? [];
    list.push(a);
    starts.set(s, list);
  }
  const lengths = surahLengths();
  const ends = new Map<number, number[]>();
  for (const [s, list] of starts) {
    const sorted = [...list].sort((x, y) => x - y);
    const last = lengths.get(s);
    if (!last) continue;
    ends.set(s, [...sorted.slice(1).map((a) => a - 1), last]);
  }
  cache = ends;
  return ends;
}

/** Ayat per surah, from the corpus file (no word index needed for this). */
function surahLengths(): Map<number, number> {
  const raw = readFileSync(path.join(process.cwd(), "data", "quran-uthmani.txt"), "utf8");
  const lengths = new Map<number, number>();
  for (const line of raw.split("\n")) {
    const [s, a] = line.split("|", 2).map(Number);
    if (Number.isInteger(s) && Number.isInteger(a)) lengths.set(s, Math.max(lengths.get(s) ?? 0, a));
  }
  return lengths;
}

/** The ayat of `surah` that end a section, ascending. Empty for an unknown surah. */
export function sectionEnds(surah: number): number[] {
  return load().get(surah) ?? [];
}
