/**
 * On repeat: what this person has been playing most lately (the owner,
 * Dec 16 2026: "i haven't listened to those jawns in a while"). It used to
 * rank TrackState.playCount, an all-time total, so a recitation played twenty
 * times in November stayed on top for good. They picked 3 of three: count
 * each month's plays (TrackListenMonth) and rank those, like Spotify's.
 *
 * **Last month's plays fade out across this one** (the owner, Jan 1 2027:
 * "on repeat is showing stuff i just played … did we reset at new years",
 * then "Fade it out"). Ranked on this month alone, the 1st put anything
 * played once that day above all of December. Last month's plays now count
 * in full on the 1st and for nothing on the last day, so the order at the end
 * of a month is the order the next one opens with: no reset.
 *
 * Whatever a month holds, something not played for `RECENT_DAYS` is out: the
 * complaint of Dec 16. So a carried play counts only for a recitation played
 * since then, and so does the top-up that fills the rows left. Pure; the
 * queries are `getOnRepeatTracks` (lib/queries.ts) and `getFriendProfile`
 * (lib/friends.ts). `pnpm test:on-repeat`.
 */

/** How long something stays On repeat without being played. */
export const RECENT_DAYS = 30;

export type MonthPlays = { trackId: string; month: string; plays: number };
export type PlayedState = { trackId: string; playCount: number; lastPlayedAt: Date | null };

/** The two months ranked on `today` ("YYYY-MM-DD"): its own, then the one before. */
export function onRepeatMonths(today: string): [string, string] {
  const [y, m] = today.split("-").map(Number);
  const before = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  return [today.slice(0, 7), before];
}

/** What one of last month's plays is worth on `today`: 1 on the 1st, 0 on the month's last day. */
export function carriedWeight(today: string): number {
  const [y, m, d] = today.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return (days - d) / (days - 1);
}

/** `today` is the listener's own date (lib/day-zone.ts), never the server's. */
export function onRepeatOrder(
  rows: MonthPlays[],
  states: PlayedState[],
  limit: number,
  today: string,
  now: Date = new Date(),
): string[] {
  const last = new Map(states.map((s) => [s.trackId, s.lastPlayedAt?.getTime() ?? 0]));
  const since = now.getTime() - RECENT_DAYS * 86_400_000;
  const [month, before] = onRepeatMonths(today);
  const carried = carriedWeight(today);

  const score = new Map<string, number>();
  for (const r of rows) {
    const worth =
      r.month === month ? r.plays : r.month === before && (last.get(r.trackId) ?? 0) >= since ? r.plays * carried : 0;
    if (worth > 0) score.set(r.trackId, (score.get(r.trackId) ?? 0) + worth);
  }
  const ids = [...score]
    // Most played first; between equals, the one played last.
    .sort(([a, x], [b, y]) => y - x || (last.get(b) ?? 0) - (last.get(a) ?? 0))
    .map(([id]) => id)
    .slice(0, limit);
  if (ids.length >= limit) return ids;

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
