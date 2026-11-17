/**
 * The listening streak, as rules over a list of days. Pure, so
 * `pnpm test:streak` can hold them without a database.
 *
 * Designed with the user in Nov 2026, after a critique asked whether a
 * Qur'an app should have a streak at all and the user wanted *more* of it,
 * Duolingo-style. What was settled:
 *
 * - A day counts once that day's goal is met (5 minutes by default, raised in
 *   Settings). The goal is stored on each day, so raising it never un-meets a
 *   day already kept.
 * - One missed day in any seven is forgiven — a "grace day", drawn clouded on
 *   Home. A second miss inside those seven ends the streak. The real history
 *   is why: 20 minutes one day and 3 the next ended a streak that was plainly
 *   still a habit.
 * - Today is never a miss while it's still today.
 * - Days are calendar days on the phone's own clock, ending at midnight (the
 *   user chose that over a 4am cut-off for late listening).
 * - It is counted in days, never "nights" or "in a row": listening happens at
 *   any hour, and with grace it isn't strictly consecutive.
 */

/** Five minutes, the goal before anyone changes it, and for days with none stored. */
export const DEFAULT_GOAL_SECONDS = 5 * 60;

/** The goals Settings offers, in minutes. */
export const GOAL_MINUTES = [5, 10, 15, 30] as const;

/** At most one forgiven miss within this many days. */
const GRACE_WINDOW_DAYS = 7;

export type Day = {
  date: string; // YYYY-MM-DD, the phone's own date
  secondsListened: number;
  goalSeconds: number | null;
};

export type DayStatus =
  /** The goal was met. */
  | "met"
  /** Missed, but forgiven: the streak carried on through it. */
  | "grace"
  /** Missed, and not part of the current streak. */
  | "missed"
  /** Today, goal not yet met. */
  | "today";

export type StreakView = {
  /** Days met in the current streak. Graces don't add to it. */
  streakDays: number;
  /** Seconds listened today, and today's goal. */
  todaySeconds: number;
  goalSeconds: number;
  /** The last seven days, oldest first, ending today. */
  week: { date: string; status: DayStatus }[];
};

export function met(day: Day | undefined): boolean {
  if (!day) return false;
  return day.secondsListened >= (day.goalSeconds ?? DEFAULT_GOAL_SECONDS);
}

/** YYYY-MM-DD `n` days before `date`, by calendar, not by 24-hour steps. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  return Math.round((tb - ta) / 86_400_000);
}

/**
 * Walks back from today. `goalToday` is the goal in force now, used for
 * today's row when it has none yet.
 */
export function computeStreak(days: Day[], today: string, goalToday: number): StreakView {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const todayRow = byDate.get(today);
  const todaySeconds = todayRow?.secondsListened ?? 0;
  const todayMet = todaySeconds >= (todayRow?.goalSeconds ?? goalToday);

  const status = new Map<string, DayStatus>();
  status.set(today, todayMet ? "met" : "today");

  let streakDays = todayMet ? 1 : 0;
  const forgiven: string[] = [];
  // Hard stop well past any plausible streak, so a corrupt row can't spin this.
  const oldest = days.reduce((min, d) => (d.date < min ? d.date : min), today);
  for (let cursor = addDays(today, -1); cursor >= addDays(oldest, -1); cursor = addDays(cursor, -1)) {
    if (met(byDate.get(cursor))) {
      status.set(cursor, "met");
      streakDays++;
      continue;
    }
    const tooClose = forgiven.some((f) => Math.abs(daysBetween(cursor, f)) < GRACE_WINDOW_DAYS);
    if (tooClose) break;
    // A grace only bridges to something: the day before it must be met, or
    // a streak of nothing would be carried along by forgiveness alone.
    if (!met(byDate.get(addDays(cursor, -1)))) break;
    forgiven.push(cursor);
    status.set(cursor, "grace");
  }

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    // A day the goal was met is shown met even when it's before a break the
    // streak can't cross: the walk above stops at the break, and every day
    // behind it came out empty — two days of 15 minutes drawn as missed.
    return {
      date,
      status: status.get(date) ?? (met(byDate.get(date)) ? "met" : "missed"),
    };
  });

  return {
    streakDays,
    todaySeconds,
    goalSeconds: todayRow?.goalSeconds ?? goalToday,
    week,
  };
}

/**
 * How full the moon is, 0 to 1: a sliver on day one, full on day fourteen
 * and from then on. The glow and the rings carry it further — see
 * components/streak-moon.tsx.
 */
export const FULL_MOON_DAYS = 14;

export function moonFraction(streakDays: number): number {
  if (streakDays <= 0) return 0;
  return Math.min(1, streakDays / FULL_MOON_DAYS);
}

/** Days that get the bigger celebration. */
export function isMilestone(streakDays: number): boolean {
  return streakDays === 7 || streakDays === FULL_MOON_DAYS || (streakDays > 0 && streakDays % 30 === 0);
}
