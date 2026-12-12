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

export type Place<T> = { track: T; index: number; startAt: number; partway: boolean };

export function placeIn<T extends { id: string }>(tracks: T[], last: LastPlayed | null): Place<T> | null {
  if (!last) return null;
  const i = tracks.findIndex((t) => t.id === last.trackId);
  if (i < 0) return null;
  if (!last.finished) {
    return { track: tracks[i], index: i, startAt: last.atSeconds, partway: last.atSeconds > 0 };
  }
  const next = i + 1;
  return next < tracks.length ? { track: tracks[next], index: next, startAt: 0, partway: false } : null;
}
