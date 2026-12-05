/**
 * What a stretch of the Qur'an is about, in ten broad themes, for Discover:
 * which night scene sits behind a passage (lib/clip-scene.ts) and, later,
 * what a listener who stays on one theme is offered next. The owner, Dec 4
 * 2026: "background images have to kind of match the vibe of what the ayah
 * is kind of giving", and the feed should curate by "a theme of the Quran".
 *
 * Never shown as a label, and not a scholar's classification: it was read
 * from the Sahih International meaning, and only the stretches read with
 * confidence are in data/quran-themes.txt (69% of ayat). The rest have no
 * theme — a wrong label is worse than no label. Mercy and reward stay two
 * themes (the owner: "Keep them separate").
 *
 * Server only (node:fs), like lib/quran-sections.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

export const THEMES = [
  "mercy",
  "creation",
  "stories",
  "judgment",
  "reward",
  "warning",
  "guidance",
  "praise",
  "revelation",
  "patience",
] as const;
export type Theme = (typeof THEMES)[number];

type Stretch = { from: number; to: number; theme: Theme };
let cache: Map<number, Stretch[]> | null = null;

function load(): Map<number, Stretch[]> {
  if (cache) return cache;
  const bySurah = new Map<number, Stretch[]>();
  const raw = readFileSync(path.join(process.cwd(), "data", "quran-themes.txt"), "utf8");
  for (const line of raw.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [s, a, b, theme] = line.split("|");
    const surah = Number(s);
    const from = Number(a);
    const to = Number(b);
    if (!Number.isInteger(surah) || !Number.isInteger(from) || !Number.isInteger(to)) continue;
    if (!(THEMES as readonly string[]).includes(theme)) continue;
    const list = bySurah.get(surah) ?? [];
    list.push({ from, to, theme: theme as Theme });
    bySurah.set(surah, list);
  }
  cache = bySurah;
  return bySurah;
}

let shares: Map<number, Map<Theme, number>> | null = null;

/**
 * How much of a surah each theme takes, as a share of the ayat that lie in
 * a stretch at all (the denominator is the stretches' reach, so no corpus
 * is read): for leaning a recitation toward a listener's themes.
 */
export function themeShares(surah: number): Map<Theme, number> {
  if (!shares) {
    shares = new Map();
    for (const [s, stretches] of load()) {
      const counts = new Map<Theme, number>();
      let total = 0;
      for (const x of stretches) {
        const n = x.to - x.from + 1;
        total += n;
        counts.set(x.theme, (counts.get(x.theme) ?? 0) + n);
      }
      shares.set(s, new Map([...counts].map(([t, n]) => [t, n / total])));
    }
  }
  return shares.get(surah) ?? new Map();
}

/** The theme of one ayah, or null where none was read with confidence. */
export function themeOf(surah: number, ayah: number): Theme | null {
  return load().get(surah)?.find((s) => ayah >= s.from && ayah <= s.to)?.theme ?? null;
}

/**
 * The theme of a passage: the one most of its ayat share. A passage that
 * straddles two subjects, or sits mostly in unlabelled ground, has none.
 */
export function themeOfPassage(surah: number, from: number, to: number): Theme | null {
  const counts = new Map<Theme, number>();
  for (let a = from; a <= to; a++) {
    const t = themeOf(surah, a);
    if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const total = to - from + 1;
  for (const [theme, n] of counts) if (n * 2 > total) return theme;
  return null;
}
