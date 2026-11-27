/**
 * The streak rules (lib/streak.ts). Days are written as a string ending
 * today: M met, s short (listened, under the goal), . nothing, so a failure
 * reads as the week it was.
 */
import { addDays, computeStreak, isMilestone, moonDay, moonFraction, type Day } from "../lib/streak";

const TODAY = "2026-11-17";

/** "MMsM" → the last four days ending today. Today's letter included. */
function hist(pattern: string, goal = 300): Day[] {
  const n = pattern.length;
  return [...pattern].flatMap((c, i) => {
    const date = addDays(TODAY, i - (n - 1));
    if (c === ".") return [];
    return [{ date, secondsListened: c === "M" ? goal + 60 : 120, goalSeconds: goal }];
  });
}
const week = (days: Day[], goal = 300) =>
  computeStreak(days, TODAY, goal)
    .week.map((d) => ({ met: "M", grace: "g", missed: ".", today: "t" })[d.status])
    .join("");
const streak = (days: Day[], goal = 300) => computeStreak(days, TODAY, goal).streakDays;

let fail = 0;
const check = (label: string, got: string | number, want: string | number) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(58)} ${got}${ok ? "" : `   want ${want}`}`);
};

// The real history in production, Nov 2026: 20 minutes on the 15th, 3 on the
// 16th, nothing yet today. The grace day is what keeps this a streak of one.
const real: Day[] = [
  { date: "2026-11-08", secondsListened: 60, goalSeconds: null },
  { date: "2026-11-15", secondsListened: 1200, goalSeconds: null },
  { date: "2026-11-16", secondsListened: 180, goalSeconds: null },
];
check("real: 15th kept, 16th forgiven, today pending", streak(real), 1);
check("real: the week strip", week(real), "....Mgt");

check("nothing ever", streak([]), 0);
check("nothing ever: the strip", week([]), "......t");
check("today met only", streak(hist("M")), 1);
check("today not yet met doesn't break yesterday's run", streak(hist("MMM.")), 3);
check("three days and today", streak(hist("MMMM")), 4);
check("a short day is a miss, forgiven once", streak(hist("MMsMM")), 4);
check("its strip", week(hist("MMsMM")), "..MMgMM");

// Met days behind a break the streak can't cross are still met days: the
// strip used to draw them empty (found by review, Nov 2026).
check("met before a break: streak", streak(hist("MM..MM.")), 2);
check("met before a break: the strip", week(hist("MM..MM.")), "MM..MMt");
check("two misses in a row end it", streak(hist("MM..M")), 1);
check("two misses within seven days end it", streak(hist("MM.MM.MM")), 4);
check("two misses eight days apart are both forgiven", streak(hist("M.MMMMMMM.MM")), 10);
check("a miss right before today's pending day is forgiven", streak(hist("MMM.s")), 3);
check("but not two", streak(hist("MM..s")), 0);
check("grace never carries a streak of nothing", streak(hist(".M.")), 1);

// Raising the goal mid-streak: earlier days keep the goal they had.
{
  const days = [
    ...hist("MMM", 300).slice(0, 2),
    { date: TODAY, secondsListened: 400, goalSeconds: 600 },
  ];
  check("raised goal: past days still count, today not yet", streak(days, 600), 2);
  check("raised goal: today's ring uses the new goal", computeStreak(days, TODAY, 600).goalSeconds, 600);
}
check("rows from before goals were stored are judged against 5 min",
  streak([{ date: addDays(TODAY, -1), secondsListened: 301, goalSeconds: null }], 900), 1);

check("month boundary walks back across it", streak(hist("M".repeat(20))), 20);

check("moon on day 1", moonFraction(1).toFixed(3), (1 / 14).toFixed(3));
check("moon full at 14", moonFraction(14), 1);
check("moon starts over on day 15", moonFraction(15).toFixed(3), (1 / 14).toFixed(3));
check("moon full again at 28", moonFraction(28), 1);
check("day 31 is day 3 of the third moon", moonDay(31), 3);
check("milestones", [6, 7, 14, 15, 28, 29, 30, 60].map((d) => (isMilestone(d) ? "y" : "n")).join(""), "nyynynyy");

// Full moons earned: every fourteenth day of a streak, dated, and kept.
const moons = (days: Day[]) => computeStreak(days, TODAY, 300).moons;
check("13 days: no moon yet", moons(hist("M".repeat(13))).length, 0);
check("14 days: one, earned today", moons(hist("M".repeat(14))).join(), TODAY);
check("31 days: two, on days 14 and 28", moons(hist("M".repeat(31))).join(), `${addDays(TODAY, -17)},${addDays(TODAY, -3)}`);
check("a grace day doesn't count toward a moon", moons(hist("M".repeat(7) + "." + "M".repeat(6))).length, 0);
check("...and the 14th met day after it does", moons(hist("M".repeat(7) + "." + "M".repeat(7))).join(), TODAY);
// The streak broke (two days missed) and began again: the moon stays.
const broke = hist("M".repeat(14) + ".." + "MMM");
check("after a break: streak is the new run", streak(broke), 3);
check("after a break: the moon earned before is kept", moons(broke).join(), addDays(TODAY, -5));
// A second miss inside seven days shortens the streak in hindsight; a moon
// already earned on its day is not taken back.
const hindsight = hist("M".repeat(10) + "." + "MMMM" + "." + "M");
check("hindsight: streak cut to the days after the first miss", streak(hindsight), 5);
check("hindsight: the moon earned on its 14th day stays", moons(hindsight).join(), addDays(TODAY, -2));
check("today not yet met earns nothing today", moons([...hist("M".repeat(13) + "s")]).length, 0);
// A long history is still quick: three years of days.
const t0 = Date.now();
const long = computeStreak(hist("M".repeat(1100)), TODAY, 300);
check("1,100 days: 78 moons", long.moons.length, 78);
check("1,100 days: under 200 ms", Date.now() - t0 < 200 ? "ok" : `${Date.now() - t0} ms`, "ok");

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
