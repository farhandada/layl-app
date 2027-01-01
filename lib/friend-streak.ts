/**
 * A friend's streak, counted on *their* day (lib/friends.ts).
 *
 * A streak hangs on the phone's own date: ListenDay rows are phone-dated,
 * and your own screens pass your phone's today. A friend's phone is not
 * asking, so its today has to be worked out, and the wrong one costs them:
 * counted a day late, a day they have not finished reads as missed, which
 * spends a grace or, with one spent that week, shows 0 beside a streak
 * that is alive on their own phone.
 *
 * Their zone is known where they turned notifications on (PushSubscription),
 * and then this is exactly what their Home shows. Where it is not, their
 * today is within a day of the circles' day (Central) either way, so the
 * streak is read on each day it could be and the longest kept: a streak is
 * never shown broken while it may still stand. That can show yesterday's
 * number for a few hours after a streak really ended, and it is the only
 * way this errs. Pure; `pnpm test:friends`.
 */
import { addDays, computeStreak, streakRecord, type Day } from "@/lib/streak";

export type FriendStreak = { streakDays: number; bestDays: number };

export function friendStreak(
  days: Day[],
  goalSeconds: number,
  at: { zoneToday: string | null; circleDay: string },
): FriendStreak {
  const read = (today: string): FriendStreak => {
    const view = computeStreak(days, today, goalSeconds);
    return {
      // A streak that can still be won back today keeps its number for
      // friends until the day is over (the owner, Dec 31 2026).
      streakDays: Math.max(view.streakDays, view.winBack?.days ?? 0),
      bestDays: streakRecord(days, today, goalSeconds).bestDays,
    };
  };
  if (at.zoneToday) return read(at.zoneToday);
  const ahead = addDays(at.circleDay, 1);
  const could = [addDays(at.circleDay, -1), at.circleDay];
  // Tomorrow only where their phone has already written it.
  if (days.some((d) => d.date === ahead)) could.push(ahead);
  return could.map(read).reduce((a, b) => ({
    streakDays: Math.max(a.streakDays, b.streakDays),
    bestDays: Math.max(a.bestDays, b.bestDays),
  }));
}
