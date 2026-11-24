/**
 * Hilal's arithmetic, apart from the database so `pnpm test:insights` can
 * hold it. lib/insights.ts reads the rows and says why the figures are
 * what they are.
 */
import { addDays, computeStreak, met, type Day } from "@/lib/streak";

export const INSIGHT_RANGES = ["today", "week", "all"] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];

export function parseRange(value: string | string[] | undefined): InsightRange {
  return (INSIGHT_RANGES as readonly string[]).includes(String(value)) ? (value as InsightRange) : "week";
}

/** "All" draws at most this many bars; past it the chart is the latest month. */
const MAX_CHART_DAYS = 30;

export type TesterDay = Day & { accountId: string; playCount: number };

export type Summary = {
  /** Seconds a day per listener, over days someone listened. Null with none. */
  averageSeconds: number | null;
  /** The same over the week before; null except for "week". */
  previousAverageSeconds: number | null;
  totalSeconds: number;
  /** Listener-days in the range: one per tester per day they listened. */
  listenerDays: number;
  goalDaysMet: number;
  recitationsStarted: number;
  /** Testers who listened on `today`, of `testerCount`. */
  listenedToday: number;
  testerCount: number;
  /** The longest streak any tester has running, in days. No name with it. */
  longestStreak: number;
  /** Seconds listened each day, oldest first, ending today. */
  chart: { date: string; seconds: number }[];
};

/**
 * Every figure the top of the screen shows. A day counts only once
 * something was heard on it: a row with 0 seconds is a play started and
 * stopped at once, and counting it would pull the average toward nothing.
 */
export function summarize(input: {
  days: TesterDay[];
  /** Each tester's current goal, for the streak; switched-off testers left out. */
  testers: { accountId: string; goalSeconds: number }[];
  today: string;
  range: InsightRange;
}): Summary {
  const { today, range } = input;
  const heard = input.days.filter((d) => d.secondsListened > 0);
  const active = new Set(input.testers.map((t) => t.accountId));

  const first = heard.reduce((min, d) => (d.date < min ? d.date : min), today);
  const from = range === "today" ? today : range === "week" ? addDays(today, -6) : first;
  const inRange = heard.filter((d) => d.date >= from && d.date <= today);

  let previousAverageSeconds: number | null = null;
  // Only a week is compared. Today against yesterday set a day still under
  // way beside a whole one, and read "▼ 97 min" every morning.
  if (range === "week") {
    const prevFrom = addDays(from, -7);
    const prev = heard.filter((d) => d.date >= prevFrom && d.date < from);
    previousAverageSeconds = average(prev);
  }

  const chartFrom = range === "all" ? maxDate(first, addDays(today, -(MAX_CHART_DAYS - 1))) : addDays(today, -6);
  const perDay = new Map<string, number>();
  for (const d of heard) perDay.set(d.date, (perDay.get(d.date) ?? 0) + d.secondsListened);
  const chart: Summary["chart"] = [];
  for (let date = chartFrom; date <= today; date = addDays(date, 1)) {
    chart.push({ date, seconds: perDay.get(date) ?? 0 });
  }

  const byTester = new Map<string, Day[]>();
  for (const d of input.days) {
    const list = byTester.get(d.accountId) ?? [];
    list.push(d);
    byTester.set(d.accountId, list);
  }
  let longestStreak = 0;
  for (const t of input.testers) {
    const s = computeStreak(byTester.get(t.accountId) ?? [], today, t.goalSeconds);
    longestStreak = Math.max(longestStreak, s.streakDays);
  }

  return {
    averageSeconds: average(inRange),
    previousAverageSeconds,
    totalSeconds: sum(inRange.map((d) => d.secondsListened)),
    listenerDays: inRange.length,
    goalDaysMet: inRange.filter((d) => met(d)).length,
    recitationsStarted: sum(input.days.filter((d) => d.date >= from && d.date <= today).map((d) => d.playCount)),
    listenedToday: new Set(heard.filter((d) => d.date === today && active.has(d.accountId)).map((d) => d.accountId))
      .size,
    testerCount: active.size,
    longestStreak,
    chart,
  };
}

function average(days: Day[]): number | null {
  return days.length ? sum(days.map((d) => d.secondsListened)) / days.length : null;
}
function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}
