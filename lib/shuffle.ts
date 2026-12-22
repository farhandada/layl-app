/**
 * Queue shuffling for the player.
 *
 * The player shuffles the queue array itself rather than keeping a separate
 * play order alongside it. That keeps `queue[index]` the only definition of
 * "what's playing" — so "Next up" in the now-playing sheet, `playAt`, `prev`
 * and `removeFromQueue` all keep working untouched, and "don't repeat a track
 * until the queue is exhausted" falls out of walking a permutation rather than
 * needing a played-set to maintain.
 */

/** Fisher–Yates. Returns a new array; the input is left alone. */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Shuffles `items` but pins the entry at `firstIndex` to the front.
 *
 * Used when shuffle is switched on mid-queue, and when a shuffled queue is
 * started from a track the user actually picked: what's playing must not
 * change under them, only what comes after it.
 */
export function shuffledFrom<T>(items: readonly T[], firstIndex: number): T[] {
  if (items.length <= 1) return items.slice();
  const at = Math.min(Math.max(firstIndex, 0), items.length - 1);
  const rest = items.filter((_, i) => i !== at);
  return [items[at], ...shuffled(rest)];
}

/**
 * A new lap under Repeat all, never opening with the one that just ended:
 * besides being heard twice running, nothing would have changed for the
 * player to load, and it stopped there (Dec 22 2026).
 */
export function shuffledLap<T>(items: readonly T[], ended: T): T[] {
  const out = shuffled(items);
  if (out.length > 1 && out[0] === ended) {
    const j = 1 + Math.floor(Math.random() * (out.length - 1));
    [out[0], out[j]] = [out[j], out[0]];
  }
  return out;
}
