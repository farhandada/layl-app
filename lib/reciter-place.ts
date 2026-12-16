/**
 * Your place in one reciter's recitations: a bookmark per reciter (a
 * tester, relayed by the owner Dec 12 2026: working through every one of
 * Abdullah Abualnaja's recitations in order, he played another reciter in
 * between and couldn't remember which surah came next).
 *
 * Read off the last recitation of this reciter the listener played
 * (TrackState, their own row only):
 *   - left partway → that one again, from where they stopped;
 *   - finished      → the one after it in the reciter's own order (the
 *                     page's list, the Qur'an's order);
 *   - the last one finished → nothing: there is no next.
 *
 * Pure, so the client can't drift from the test (`pnpm test:reciter-place`).
 */

export type LastPlayed = {
  trackId: string;
  /** Played to the end, or left within sight of it (queries.ts isFinishedAt). */
  finished: boolean;
  /** Where they stopped, when not finished; 0 = only started. */
  atSeconds: number;
};

/**
 * `after`: the one finished, when the bookmark moved past it, so the row can
 * say what it follows ("After Al-Baqarah"): last played folded into the one
 * row, as a series page's button does (Dec 16 2026), not a second row.
 */
export type Place<T> = { track: T; index: number; startAt: number; partway: boolean; after: T | null };

export function placeIn<T extends { id: string }>(tracks: T[], last: LastPlayed | null): Place<T> | null {
  if (!last) return null;
  const i = tracks.findIndex((t) => t.id === last.trackId);
  if (i < 0) return null;
  if (!last.finished) {
    return { track: tracks[i], index: i, startAt: last.atSeconds, partway: last.atSeconds > 0, after: null };
  }
  const next = i + 1;
  return next < tracks.length ? { track: tracks[next], index: next, startAt: 0, partway: false, after: tracks[i] } : null;
}
