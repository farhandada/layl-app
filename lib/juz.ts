/**
 * The 30 juz: where each starts, and what someone has heard of one.
 *
 * Starts are Tanzil's Quran Metadata (CC BY 3.0), the source of
 * data/quran-sections.txt, and match alquran.cloud's published index on all
 * 30 (checked Dec 21 2026). `pnpm test:juz` holds that they run on without a
 * gap and cover 6,236 ayat. Client-safe.
 */
import { SURAH_AYAH_COUNTS, SURAH_NAMES } from "@/lib/surahs";

export const JUZ_COUNT = 30;

const STARTS: readonly (readonly [surah: number, ayah: number])[] = [
  [1, 1], [2, 142], [2, 253], [3, 93], [4, 24], [4, 148], [5, 82], [6, 111], [7, 88], [8, 41],
  [9, 93], [11, 6], [12, 53], [15, 1], [17, 1], [18, 75], [21, 1], [23, 1], [25, 21], [27, 56],
  [29, 46], [33, 31], [36, 28], [39, 32], [41, 47], [46, 1], [51, 31], [58, 1], [67, 1], [78, 1],
];

/** A stretch of one surah inside a juz; `first` is its first ayah's place in the juz, 1 up. */
export type JuzPart = { surah: number; from: number; to: number; first: number };

export function isJuz(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= JUZ_COUNT;
}

export function juzParts(juz: number): JuzPart[] {
  const [surah, ayah] = STARTS[juz - 1];
  const next = STARTS[juz] ?? [115, 1];
  const parts: JuzPart[] = [];
  let first = 1;
  for (let s = surah; s <= next[0] && s <= 114; s++) {
    const from = s === surah ? ayah : 1;
    const to = s === next[0] ? next[1] - 1 : SURAH_AYAH_COUNTS[s - 1];
    if (to < from) continue;
    parts.push({ surah: s, from, to, first });
    first += to - from + 1;
  }
  return parts;
}

export function juzSize(juz: number): number {
  return juzParts(juz).reduce((n, p) => n + p.to - p.from + 1, 0);
}

/** "Aal-E-Imran 93 to An-Nisa 23", "Al-Baqarah 142 to 252" */
export function juzRange(juz: number): string {
  const parts = juzParts(juz);
  const a = parts[0];
  const b = parts[parts.length - 1];
  return `${SURAH_NAMES[a.surah - 1]} ${a.from} to ${a.surah === b.surah ? "" : `${SURAH_NAMES[b.surah - 1]} `}${b.to}`;
}

/** Which juz hold any of this surah. */
export function juzOfSurah(surah: number): number[] {
  return Array.from({ length: JUZ_COUNT }, (_, i) => i + 1).filter((j) => juzParts(j).some((p) => p.surah === surah));
}

export type Range = [from: number, to: number];

export function parseHeard(raw: string): Range[] {
  return raw
    .split(",")
    .map((r) => r.split("-").map(Number))
    .filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a)
    .map(([a, b]) => [a, b] as Range);
}

/** The two together, in order, touching ones joined. */
export function joinRanges(a: Range[], b: Range[]): Range[] {
  const out: Range[] = [];
  for (const [from, to] of [...a, ...b].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const formatHeard = (ranges: Range[]): string => ranges.map((r) => r.join("-")).join(",");

/** Ayat of a surah as places in the juz; what lies outside the juz is dropped. */
export function placesInJuz(juz: number, surah: number, ayat: Range[]): Range[] {
  const part = juzParts(juz).find((p) => p.surah === surah);
  if (!part) return [];
  return ayat
    .map(([a, b]): Range => [Math.max(a, part.from), Math.min(b, part.to)])
    .filter(([a, b]) => b >= a)
    .map(([a, b]): Range => [part.first + a - part.from, part.first + b - part.from]);
}

export const heardAll = (juz: number, heard: Range[]): boolean =>
  heard.length === 1 && heard[0][0] === 1 && heard[0][1] >= juzSize(juz);

export const isHeard = (heard: Range[], place: number): boolean => heard.some(([a, b]) => place >= a && place <= b);

/** One juz as the circle sees it. `holder` is a current member, or null. */
export type JuzTile = { juz: number; holder: string | null; done: boolean };

export type CircleQuran = {
  tiles: JuzTile[];
  /** The circles' day the last one was done, once all 30 are. */
  finished: string | null;
};
