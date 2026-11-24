/**
 * Hilal's arithmetic (`summarize` in lib/insights.ts): averages over days
 * someone listened, the goal rate, the range edges and the comparison
 * period. Three made-up testers; the owner is never in the input.
 */
import { summarize, type TesterDay } from "../lib/insights-summary";
import { addDays } from "../lib/streak";

const TODAY = "2026-11-23";
const d = (accountId: string, ago: number, minutes: number, plays = 1, goalMin = 5): TesterDay => ({
  accountId,
  date: addDays(TODAY, -ago),
  secondsListened: minutes * 60,
  goalSeconds: goalMin * 60,
  playCount: plays,
});

const days: TesterDay[] = [
  // a: every day for 9 days, 10 min (goal met), so a 9-day streak.
  ...Array.from({ length: 9 }, (_, i) => d("a", i, 10)),
  // b: today 2 min (short of goal), 3 days ago 20 min, 8 days ago 30 min.
  d("b", 0, 2),
  d("b", 3, 20),
  d("b", 8, 30),
  // c: a play started and stopped today (0 s) — not a listener-day.
  d("c", 0, 0, 1),
];
const testers = ["a", "b", "c"].map((accountId) => ({
  accountId,
  goalSeconds: 300,
}));

let fail = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${label.padEnd(52)} ${JSON.stringify(got)}${ok ? "" : `   want ${JSON.stringify(want)}`}`,
  );
};

const week = summarize({ days, testers, today: TODAY, range: "week" });
// a: 7 days × 10; b: 2 + 20. 9 listener-days, 92 min.
check("week: listener-days skip a 0-second row", week.listenerDays, 9);
check("week: total minutes", week.totalSeconds / 60, 92);
check("week: average per listener-day (min)", Math.round((week.averageSeconds! / 60) * 100) / 100, 10.22);
check("week: goal met on", week.goalDaysMet, 8);
check("week: plays count the 0-second start", week.recitationsStarted, 10);
check("week: listened today (c heard nothing)", [week.listenedToday, week.testerCount], [2, 3]);
check("week: week before = a ×2 at 10, b at 30", Math.round(week.previousAverageSeconds! / 60), 17);
check("week: chart is 7 days ending today", [week.chart.length, week.chart[6].date], [7, TODAY]);
check("week: chart today = a 10 + b 2", week.chart[6].seconds / 60, 12);
check("longest streak running", week.longestStreak, 9);

const today = summarize({ days, testers, today: TODAY, range: "today" });
check("today: average (10 + 2) / 2", today.averageSeconds! / 60, 6);
check("today: not compared with a whole yesterday", today.previousAverageSeconds, null);

const all = summarize({ days, testers, today: TODAY, range: "all" });
check("all: every listener-day", all.listenerDays, 12);
check("all: no comparison period", all.previousAverageSeconds, null);
check("all: chart starts at the first day heard", all.chart[0].date, addDays(TODAY, -8));

const none = summarize({ days: [], testers: [], today: TODAY, range: "week" });
check("nobody: no average, not zero", none.averageSeconds, null);

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
