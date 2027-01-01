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
 * - A missed day ends the streak, and for the day after it can be won back:
 *   tap Restore, then listen double the goal that day (the owner, Dec 31
 *   2026; `WinBack` below). Won, the missed day counts as a day. Once a
 *   Sunday-to-Saturday week, and only a win spends it.
 * - Before that (`WIN_BACK_FROM`) one missed day in any seven was forgiven
 *   by itself, a "grace day", drawn clouded. Those clouds stay.
 * - A missed day can also be forgiven by hand (`Day.forgiven`, the
 *   owner's ask, Dec 29 2026). It is drawn clouded like a grace day, adds
 *   nothing to the count, and doesn't use up the one in seven.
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

/** At most one forgiven miss within this many days, for misses before WIN_BACK_FROM. */
const GRACE_WINDOW_DAYS = 7;

/**
 * The first day a miss is no longer clouded by itself and has to be won
 * back. The day this ships: a miss before it was forgiven under the rule
 * people were living by, and stays forgiven. `WIN_BACK_FROM` in
 * .env.development moves it on this Mac only.
 */
const WIN_BACK_FROM = "2027-01-01";

export function winBackFrom(): string {
  const dev = process.env.NODE_ENV !== "production" ? process.env.WIN_BACK_FROM : undefined;
  return dev || WIN_BACK_FROM;
}

/** A streak shorter than this isn't worth a screen about losing it. */
export const WIN_BACK_MIN_DAYS = 3;

/** The most the doubled day asks for on top of the goal: 30 minutes becomes 45, not an hour. */
const WIN_BACK_MAX_EXTRA_SECONDS = 15 * 60;

/** What the day after a miss has to reach to win the streak back. */
export function winBackTarget(goalSeconds: number): number {
  return goalSeconds + Math.min(goalSeconds, WIN_BACK_MAX_EXTRA_SECONDS);
}

export type Day = {
  date: string; // YYYY-MM-DD, the phone's own date
  secondsListened: number;
  goalSeconds: number | null;
  /** Missed, and forgiven by hand (scripts/forgive-day.ts). Nothing on a day that was met. */
  forgiven?: boolean;
  /** Missed, and won back the day after: a day of the streak like any other. */
  wonBack?: boolean;
  /** On this day, Restore was tapped: reaching winBackTarget wins back the day before. */
  restoring?: boolean;
  /** Recitations started that day; only the account calendar's day sheet reads it. */
  playCount?: number;
  /** How many reciters that day's listening was of, for the same sheet. */
  reciterCount?: number;
};

export type DayStatus =
  /** The goal was met. */
  | "met"
  /** Missed, and won back the day after by listening double. Counts as met. */
  | "won"
  /** Missed, but forgiven: the streak carried on through it. */
  | "grace"
  /** Missed, and not part of the current streak. */
  | "missed"
  /** Today, goal not yet met. */
  | "today";

/** A streak lost yesterday that can still be won back today. */
export type WinBack = {
  /** What the streak was when it was lost. */
  days: number;
  /** Seconds today has to reach; everything listened today counts. */
  targetSeconds: number;
  /** Restore has been tapped. */
  taken: boolean;
};

export type StreakView = {
  /** Days met in the current streak. Graces don't add to it. */
  streakDays: number;
  /** Seconds listened today, and today's goal. */
  todaySeconds: number;
  goalSeconds: number;
  /**
   * The goal from tomorrow, only when it isn't today's: a day already met
   * keeps the goal it was met under (setGoalMinutes), so a change made after
   * that waits. Optional: a view kept on a phone from before has none.
   */
  nextGoalSeconds?: number;
  /** The last seven days, oldest first, ending today. */
  week: { date: string; status: DayStatus }[];
  /**
   * The date each full moon was earned, oldest first: every fourteenth day of
   * a streak, in this streak or one before it. Kept through a break.
   */
  moons: string[];
  /** Only on the day after a miss that can be won back, until it is. */
  winBack?: WinBack;
};

export function met(day: Day | undefined): boolean {
  if (!day) return false;
  if (day.wonBack) return true;
  return day.secondsListened >= (day.goalSeconds ?? DEFAULT_GOAL_SECONDS);
}

/** YYYY-MM-DD `n` days before `date`, by calendar, not by 24-hour steps. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** A date as a count of days, so a long history is walked in integers. */
function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

/** Which days were forgiven by hand, for the walk below. */
function forgivenDays(days: Day[]): (n: number) => boolean {
  const set = new Set(days.filter((d) => d.forgiven).map((d) => dayNumber(d.date)));
  return (n) => set.has(n);
}

/** Which days were won back, drawn with their own mark. */
function wonDays(days: Day[]): Set<number> {
  return new Set(days.filter((d) => d.wonBack).map((d) => dayNumber(d.date)));
}

/** The Sunday starting day `n`'s week. Day 0 was a Thursday. */
const sundayOf = (n: number) => n - ((((n + 4) % 7) + 7) % 7);

/**
 * The streak as it stood at the end of day `end`, walking back from it: met
 * days count, one miss in any seven before WIN_BACK_FROM is forgiven if the
 * day before it was met, and anything else ends it. `mark` is told what each day behind `end` was.
 */
function runEndingAt(
  isMet: (n: number) => boolean,
  isForgiven: (n: number) => boolean,
  end: number,
  oldest: number,
  mark?: (n: number, status: DayStatus) => void,
): number {
  let streakDays = isMet(end) ? 1 : 0;
  const forgiven: number[] = [];
  const noGraceFrom = dayNumber(winBackFrom());
  // Hard stop well past any plausible streak, so a corrupt row can't spin this.
  for (let cursor = end - 1; cursor >= oldest - 1; cursor--) {
    if (isMet(cursor)) {
      mark?.(cursor, "met");
      streakDays++;
      continue;
    }
    // Forgiven by hand: carried over without spending the week's own grace.
    if (isForgiven(cursor)) {
      mark?.(cursor, "grace");
      continue;
    }
    if (cursor >= noGraceFrom) break;
    const tooClose = forgiven.some((f) => Math.abs(cursor - f) < GRACE_WINDOW_DAYS);
    if (tooClose) break;
    // A grace only bridges to something: the day before it must be met, or
    // a streak of nothing would be carried along by forgiveness alone.
    if (!isMet(cursor - 1) && !isForgiven(cursor - 1)) break;
    forgiven.push(cursor);
    mark?.(cursor, "grace");
  }
  return streakDays;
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

  const todayN = dayNumber(today);
  const metDays = new Set<number>();
  let oldest = todayN;
  for (const d of days) {
    const n = dayNumber(d.date);
    if (n < oldest) oldest = n;
    if (n !== todayN && met(d)) metDays.add(n);
  }
  if (todayMet) metDays.add(todayN);
  const isMet = (n: number) => metDays.has(n);
  const isForgiven = forgivenDays(days);
  const won = wonDays(days);

  const status = new Map<number, DayStatus>();
  status.set(todayN, todayMet ? "met" : "today");
  const streakDays = runEndingAt(isMet, isForgiven, todayN, oldest, (n, s) => status.set(n, s));

  const week = Array.from({ length: 7 }, (_, i) => {
    const n = todayN + i - 6;
    // A day the goal was met is shown met even when it's before a break the
    // streak can't cross: the walk above stops at the break, and every day
    // behind it came out empty — two days of 15 minutes drawn as missed.
    return {
      date: addDays(today, i - 6),
      status: won.has(n) ? "won" : (status.get(n) ?? (isMet(n) ? "met" : "missed")),
    };
  });

  // Every day, up to today, on which the streak as it stood that day reached
  // a whole number of moons. Asked of each day by itself, with only what was
  // known then, so a moon once earned is never taken back by what came after
  // — a later miss can shorten the streak in hindsight, not the count.
  const moons: string[] = [];
  for (const n of [...metDays].sort((a, b) => a - b)) {
    if (n > todayN) break;
    if (runEndingAt(isMet, isForgiven, n, oldest) % FULL_MOON_DAYS === 0) moons.push(addDays(today, n - todayN));
  }

  const goalSeconds = todayRow?.goalSeconds ?? goalToday;

  // Yesterday missed, and the day before it still standing (two misses in a
  // row are gone), with this week's win unspent. A win is spent in the week
  // it was made: the day after the day it won back.
  let winBack: WinBack | undefined;
  const missed = todayN - 1;
  const standing = isMet(missed - 1) || isForgiven(missed - 1);
  if (missed >= dayNumber(winBackFrom()) && !isMet(missed) && !isForgiven(missed) && standing) {
    const spent = [...won].some((n) => sundayOf(n + 1) === sundayOf(todayN));
    const lost = spent ? 0 : runEndingAt(isMet, isForgiven, missed - 1, oldest);
    if (lost >= WIN_BACK_MIN_DAYS) {
      winBack = { days: lost, targetSeconds: winBackTarget(goalSeconds), taken: todayRow?.restoring === true };
    }
  }

  return {
    streakDays,
    todaySeconds,
    goalSeconds,
    ...(goalToday !== goalSeconds ? { nextGoalSeconds: goalToday } : {}),
    week,
    moons,
    ...(winBack ? { winBack } : {}),
  };
}

/**
 * The moon is fourteen days: a sliver on day one, full on day fourteen, and a
 * new sliver on day fifteen. Each one finished is counted (`StreakView.moons`)
 * and the streak's own number never starts over.
 *
 * Until Nov 26 2026 it filled once and stayed full, with a glow and a ring
 * per thirty days after. The owner: "if it becomes full make it empty again?
 * isnt that how real life works, also gives more motivation" — past day
 * fourteen there was nothing left to fill.
 */
export type WeekDay = {
  date: string;
  /** "future": a day of this week still to come, drawn as an empty outline. */
  status: DayStatus | "future";
  today: boolean;
};

/**
 * The week a row of dots or moons draws: Sunday to Saturday, the week this
 * app uses everywhere (the owner, Dec 13 2026), with today where it falls
 * and the days after it still to come (the owner, Dec 15 2026). Until then
 * every row was the last seven days ending today, its letters sliding a day
 * each morning.
 *
 * Built from `StreakView.week` (the last seven days, oldest first, ending
 * today): Sunday up to today is always inside it, so nothing new is asked
 * of the server and a view kept on the phone from before draws the same.
 */
export function sundayWeek(week: { date: string; status: DayStatus }[]): WeekDay[] {
  if (week.length === 0) return [];
  const today = week[week.length - 1].date;
  const dow = new Date(`${today}T12:00:00`).getDay();
  const sunday = addDays(today, -dow);
  const byDate = new Map(week.map((d) => [d.date, d.status]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(sunday, i);
    return {
      date,
      status: i > dow ? "future" : (byDate.get(date) ?? "missed"),
      today: i === dow,
    };
  });
}

export const FULL_MOON_DAYS = 14;

/** Which day of the current moon this is, 1 to 14; 0 before the first. */
export function moonDay(streakDays: number): number {
  if (streakDays <= 0) return 0;
  return ((streakDays - 1) % FULL_MOON_DAYS) + 1;
}

/** How full the moon is, 0 to 1. */
export function moonFraction(streakDays: number): number {
  return moonDay(streakDays) / FULL_MOON_DAYS;
}

/** Days that get the bigger celebration: the first week, every full moon, every thirty. */
export function isMilestone(streakDays: number): boolean {
  if (streakDays <= 0) return false;
  return streakDays === 7 || streakDays % FULL_MOON_DAYS === 0 || streakDays % 30 === 0;
}

/** A calendar day on the account screen: a streak day, one still to come, or one before you joined. */
export type MonthDayStatus = DayStatus | "future" | "before";

/**
 * One day of the account calendar. A day with something on record carries
 * what a tap on it shows (components/day-sheet.tsx): the seconds listened,
 * the recitations started, and the goal that day was judged by. All absent
 * on a day with no row, and `goalSeconds` on a day older than stored goals:
 * unknown is left out, never drawn as a guess.
 */
export type MonthDay = {
  date: string;
  status: MonthDayStatus;
  seconds?: number;
  plays?: number;
  goalSeconds?: number;
  /** Reciters heard that day: the sheet keeps this many rows before their names arrive. */
  reciters?: number;
};

export type StreakRecord = {
  /** The longest the streak has ever been, counted by the same rules. */
  bestDays: number;
  /** Every day of today's month, the 1st first. */
  month: MonthDay[];
  /**
   * Every month from the one you joined in to today's, oldest first, each
   * as `month` is (the owner, Dec 11 2026: swipe back "up until the
   * beginning of your account"). Absent from a server older than that.
   */
  months?: MonthDay[][];
  /** The day you joined, ringed gold on the calendar (pick 2 of mockups/month-swipe). */
  joined?: string;
};

function nextMonth(first: string): string {
  const [y, m] = first.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** The account screen's streak: as Home has it, plus its record and month. */
export type ProfileStreak = { streakDays: number; record: StreakRecord };

/**
 * The account screen's streak record: the best streak there has been and
 * today's month as a calendar (the owner's pick, 2 of three, Dec 5 2026).
 *
 * Both by `computeStreak`'s own rules, never by "days in a row": the
 * mock-up's first draft counted a plain run (13 days) beside a streak that
 * forgives a miss, and a calendar of lit days with a gap read as wrong
 * beside "5 days" — the gap was a grace day. So a grace is drawn as one, and
 * the best is the longest a streak ever stood on any day it was met.
 */
export function streakRecord(days: Day[], today: string, goalToday: number, joinedOn?: string): Required<StreakRecord> {
  const todayN = dayNumber(today);
  const metDays = new Set<number>();
  let oldest = todayN;
  for (const d of days) {
    const n = dayNumber(d.date);
    if (n < oldest) oldest = n;
    if (n !== todayN && met(d)) metDays.add(n);
  }
  const todayRow = days.find((d) => d.date === today);
  if ((todayRow?.secondsListened ?? 0) >= (todayRow?.goalSeconds ?? goalToday)) metDays.add(todayN);
  const isMet = (n: number) => metDays.has(n);
  const isForgiven = forgivenDays(days);
  const won = wonDays(days);

  let bestDays = 0;
  for (const n of metDays) {
    if (n > todayN) continue;
    // Only the last day of a run can hold its best; the rest are shorter.
    if (isMet(n + 1)) continue;
    bestDays = Math.max(bestDays, runEndingAt(isMet, isForgiven, n, oldest));
  }
  // A run that ends in a forgiven miss and carries on past it is caught by
  // the walk from its far end; today's run is walked from today.
  bestDays = Math.max(bestDays, runEndingAt(isMet, isForgiven, todayN, oldest));

  // A miss is a grace only when today's streak forgave it, as Home's week
  // strip has it (computeStreak): one walk, from today. A miss a streak
  // forgave before it broke is drawn missed, or the calendar and Home would
  // draw the same day two ways (a dashed ring here, an empty dot there).
  // Every month, back to the first, is drawn by this same walk.
  const graces = new Set<number>();
  runEndingAt(isMet, isForgiven, todayN, oldest, (n, s) => {
    if (s === "grace") graces.add(n);
  });

  // Joined: the account's own date if given, else the first day on record,
  // whichever is earlier (the owner's listening predates the Account table).
  const firstKey = days.reduce((a, d) => (d.date < a ? d.date : a), today);
  const joined = joinedOn && joinedOn < firstKey ? joinedOn : firstKey;
  const joinedN = dayNumber(joined);

  const rows = new Map(days.map((d) => [d.date, d]));
  const monthFrom = (first: string): MonthDay[] => {
    const [y, m] = first.split("-").map(Number);
    const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstN = dayNumber(first);
    return Array.from({ length }, (_, i) => {
      const n = firstN + i;
      const status: MonthDayStatus =
        n > todayN
          ? "future"
          : isMet(n)
            ? won.has(n)
              ? "won"
              : "met"
            : n === todayN
              ? "today"
              : graces.has(n)
                ? "grace"
                : n < joinedN
                  ? "before"
                  : "missed";
      const date = addDays(first, i);
      const row = rows.get(date);
      // Today is judged by the goal in force now until its row says otherwise.
      const goal = row?.goalSeconds ?? (n === todayN ? goalToday : null);
      return {
        date,
        status,
        ...(row && row.secondsListened > 0 ? { seconds: row.secondsListened } : {}),
        ...(row?.playCount ? { plays: row.playCount } : {}),
        ...(row?.reciterCount ? { reciters: row.reciterCount } : {}),
        ...((row || n === todayN) && goal ? { goalSeconds: goal } : {}),
      };
    });
  };
  const months: MonthDay[][] = [];
  for (let first = `${joined.slice(0, 7)}-01`; first <= today; first = nextMonth(first)) months.push(monthFrom(first));
  const month = months[months.length - 1];
  return { bestDays, month, months, joined };
}
