/**
 * Small pieces Discover draws a passage with, shared with first-open's
 * picture of it (components/tour-feed.tsx), so the tour shows the feed as it
 * is rather than a copy that drifts (client-safe).
 */

/** The end-of-ayah mark with its number inside, as one string: as two text nodes the number is drawn beside the mark. */
export function ayahMark(n: number): string {
  return `۝${String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)])}`;
}

/**
 * A surah's own colour, for the glow behind its words: the same surah is the
 * same colour every time, and neighbours in the feed differ. The golden
 * angle spreads 114 of them round the wheel without two alike in a row.
 */
export function hueOf(surahNumber: number | null): number {
  return ((surahNumber ?? 1) * 137.5) % 360;
}
