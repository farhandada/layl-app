import { clockIn, dateKeyIn } from "@/lib/time-zone";
import {
  DAYTIME_FROM_MINUTES,
  DAYTIME_UNTIL_MINUTES,
  KAHF_FROM_MINUTES,
  WEEKLY_FROM_MINUTES,
  remindMinuteOn,
} from "@/lib/push-rules";

/**
 * When the notification pass (lib/push.ts) has to wake the database itself.
 *
 * Neon's free plan sleeps the database after five minutes without a query
 * and bills every minute it is awake; it allows 100 CU-hours a month. The
 * pass ran every five minutes, so the database never slept: about 180
 * CU-hours a month at the smallest size, for a pass that sends a handful of
 * notifications a day. Nov 29 2026 the project stood at 93 of 100 with two
 * days left, and over the limit the site goes down until the month turns.
 *
 * Nothing about what is sent or when changes. A pass can find something due
 * for only two reasons: a moment on a phone's clock arrives (its reminder
 * time, Friday 1 PM, Sunday 6 PM, a daytime hour for new recitations), or
 * something in the database changed (listening, a setting, a circle, a new
 * recitation). Everything in the second group arrives through this server
 * and wakes the database itself, and instrumentation.ts runs a pass behind
 * it while the database is awake anyway. This file answers the first: did
 * one of those moments fall inside a window. Only then is the database woken
 * just for the pass.
 *
 * New recitations are the one change that does not come through the server
 * (the import worker writes them from elsewhere), so a phone that follows
 * anyone gets a moment on every daytime hour and at the day's last daytime
 * minute. "New from" waits half an hour after the newest recitation anyway
 * and goes once a day; it can now come up to an hour after that, the same
 * day, when nobody is using the app.
 */
export type ScheduleSub = {
  timeZone: string;
  endpoint: string;
  remindAt: number | null;
  kahf: boolean;
  weekly: boolean;
  followed: boolean;
  disabled: boolean;
};

const FRIDAY = 5;
const SUNDAY = 0;

/** The minutes into `day` (on the phone's clock) at which this phone has a moment. */
export function momentsOn(sub: ScheduleSub, dateKey: string, weekday: number): number[] {
  const out: number[] = [];
  if (sub.remindAt !== null) out.push(remindMinuteOn(sub.remindAt, sub.endpoint, dateKey));
  if (sub.kahf && weekday === FRIDAY) out.push(KAHF_FROM_MINUTES);
  if (sub.weekly && weekday === SUNDAY) out.push(WEEKLY_FROM_MINUTES);
  if (sub.followed) {
    for (let m = DAYTIME_FROM_MINUTES; m < DAYTIME_UNTIL_MINUTES; m += 60) out.push(m);
    // The last daytime minute too, or one due at 21:40 would wait for the
    // morning where the old pass told it that evening.
    out.push(DAYTIME_UNTIL_MINUTES - 1);
  }
  return out;
}

/**
 * Whether any phone has a moment in (from, to]. The window is a tick or two
 * long; one crossing midnight on the phone's clock is read as the end of one
 * day and the start of the next.
 */
export function momentBetween(subs: ScheduleSub[], from: Date, to: Date): boolean {
  if (to <= from) return false;
  for (const sub of subs) {
    if (sub.disabled) continue;
    const a = clockIn(sub.timeZone, from);
    const b = clockIn(sub.timeZone, to);
    const dayA = dateKeyIn(sub.timeZone, from);
    const dayB = dateKeyIn(sub.timeZone, to);
    // A zone Intl can't read: wake, as the pass before this did every time.
    if (!a || !b || !dayA || !dayB) return true;
    const inRange = (m: number, lo: number, hi: number) => m > lo && m <= hi;
    if (dayA === dayB) {
      if (momentsOn(sub, dayB, b.weekday).some((m) => inRange(m, a.minutes, b.minutes))) return true;
    } else {
      if (momentsOn(sub, dayA, a.weekday).some((m) => inRange(m, a.minutes, 24 * 60))) return true;
      if (momentsOn(sub, dayB, b.weekday).some((m) => inRange(m, -1, b.minutes))) return true;
    }
  }
  return false;
}
