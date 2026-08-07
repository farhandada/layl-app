/**
 * Deterministic fallback avatars for reciters without a curated photo.
 *
 * Everything here is a pure function of the reciter's name, so the same
 * reciter always gets the same colour and initials — across reloads, across
 * devices, and on the server and client alike (no hydration mismatch).
 */

/** Words that shouldn't drive initials: "Maher Al Meaqli" → MM, not MA. */
const PARTICLES = new Set([
  "al",
  "el",
  "as",
  "ar",
  "at",
  "an",
  "ad",
  "ash",
  "adh",
  "az",
  "bin",
  "ibn",
  "bint",
  "abu",
  "abd",
  "the",
  "of",
]);

/**
 * Fixed saturation and lightness, hue driven by the name.
 *
 * A small fixed palette collided badly on this data — plenty of these names
 * share initials ("Ahmad Al-Ajmy" and "Abdullah Abualnaja" are both AA), so
 * colour is doing the work of telling them apart. A continuous hue gives ~360
 * values instead of 10, while pinning S and L keeps them one visual family.
 * L=58% stays readable behind the near-black initials at every hue.
 */
const SATURATION = 52;

/**
 * Hues come from evenly spaced buckets rather than the raw 0–359 range.
 * A continuous hue let near-identical values through — two "AA" reciters came
 * out 3° apart, which reads as the same colour. Bucketing the *hash* (not the
 * hue) guarantees any two distinct avatars differ by at least 360/24 = 15°.
 *
 * 24 buckets alone collided often on a small library, so a second lightness
 * dimension widens the space to 48 combinations while keeping that 15° floor.
 * Both lightness values stay bright enough for the near-black initials.
 */
const HUE_BUCKETS = 24;
const LIGHTNESS_STEPS = [58, 72] as const;

/** FNV-1a plus an avalanche mix, so similar names land on distant hues. */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Strips a leading article so "Al-Shuraim" contributes S rather than A. */
function stripArticle(word: string): string {
  const bare = word.replace(/^(al|el|as|ar|at|an|ad|ash|adh|az)[-'']/i, "");
  return bare || word;
}

function significantWords(name: string): string[] {
  return name
    .split(/[\s]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""))
    .filter(Boolean)
    .map(stripArticle)
    .filter((w) => !PARTICLES.has(w.toLowerCase()));
}

/** One or two letters: first and last significant word. */
export function initials(name: string): string {
  const words = significantWords(name);
  if (words.length === 0) return "?";

  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";

  return (first + last).toUpperCase() || "?";
}

export function avatarColor(name: string): string {
  const h = hash(name.toLowerCase());
  const hue = (h % HUE_BUCKETS) * (360 / HUE_BUCKETS);
  // A different slice of the hash, so lightness doesn't track hue.
  const lightness = LIGHTNESS_STEPS[(h >>> 8) % LIGHTNESS_STEPS.length];
  return `hsl(${hue} ${SATURATION}% ${lightness}%)`;
}

/** URL-safe slug, used to match files in public/reciters/. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // drop combining diacritics
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
