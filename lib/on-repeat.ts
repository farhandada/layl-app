/**
 * On repeat: what this person has been playing most this month (the owner,
 * Dec 16 2026: "i haven't listened to those jawns in a while"). It used to
 * rank TrackState.playCount, an all-time total, so a recitation played twenty
 * times in November stayed on top for good. They picked 3 of three: count
 * each month's plays (TrackListenMonth) and rank this month's, like Spotify's
 * — over "only what was played in the last 30 days" and "an all-time count
 * that fades".
 *
 * The month starts empty (on the 1st, and on the day this shipped), so the
 * rows after this month's are topped up from what was played lately
 * (`RECENT_DAYS`), never from the all-time total alone: something not played
 * in a month does not come back to fill a gap. Pure; the query is
 * `getOnRepeatTracks` in lib/queries.ts. `pnpm test:on-repeat`.
 */

/** How far back a top-up reaches: a month, as the name says. */
export const RECENT_DAYS = 30;

export type MonthPlays = { trackId: string; plays: number };
export type PlayedState = { trackId: string; playCount: number; lastPlayedAt: Date | null };

export function onRepeatOrder(
  month: MonthPlays[],
  states: PlayedState[],
  limit: number,
  now: Date = new Date(),
): string[] {
  const last = new Map(states.map((s) => [s.trackId, s.lastPlayedAt?.getTime() ?? 0]));
  const ranked = month
    .filter((m) => m.plays > 0)
    // More plays this month first; between equals, the one played last.
    .sort((a, b) => b.plays - a.plays || (last.get(b.trackId) ?? 0) - (last.get(a.trackId) ?? 0))
    .map((m) => m.trackId);
  const ids = ranked.slice(0, limit);
  if (ids.length >= limit) return ids;

  const since = now.getTime() - RECENT_DAYS * 86_400_000;
  const taken = new Set(ids);
  const topUp = states
    .filter((s) => s.playCount > 0 && !taken.has(s.trackId) && (s.lastPlayedAt?.getTime() ?? 0) >= since)
    .sort(
      (a, b) =>
        b.playCount - a.playCount ||
        (b.lastPlayedAt?.getTime() ?? 0) - (a.lastPlayedAt?.getTime() ?? 0),
    )
    .map((s) => s.trackId);
  return [...ids, ...topUp].slice(0, limit);
}
