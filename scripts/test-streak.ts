/**
 * The streak rules (lib/streak.ts). Days are written as a string ending
 * today: M met, s short (listened, under the goal), . nothing, so a failure
 * reads as the week it was.
 */
import { addDays, computeStreak, isMilestone, moonDay, moonFraction, streakRecord, sundayWeek, type Day } from "../lib/streak";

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
// F: a miss forgiven by hand.
{
  const f = (p: string) => hist(p.replaceAll("F", "s")).map((d) => {
    const i = p.length - 1 - Math.round((Date.parse(TODAY) - Date.parse(d.date)) / 86_400_000);
    return { ...d, forgiven: p[i] === "F" };
  });
  check("two misses in a week, one forgiven by hand: the streak stands", streak(f("MMFMM.MM")), 6);
  check("its strip draws both clouded", week(f("MMFMM.MM")), "MgMMgMM");
  check("either one of the two will do", streak(f("MMsMMFMM")), 6);
  check("forgiven by hand adds nothing to the count", streak(f("MMFM")), 3);
  check("the calendar and best agree", streakRecord(f("MMFMM.MM"), TODAY, 300).bestDays, 6);
  check("a forgiven day can sit beside a grace", streak(f("MMFsMM")), 4);
}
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

// The account screen's record (streakRecord): the best streak and the month,
// by the streak's own rules. The first mock-up counted a plain run.
const best = (days: Day[]) => streakRecord(days, TODAY, 300).bestDays;
const month = (days: Day[]) =>
  streakRecord(days, TODAY, 300)
    .month.map((d) => ({ met: "M", grace: "g", missed: ".", today: "t", future: "f", before: "b" })[d.status])
    .join("");
check("best: nothing ever", best([]), 0);
check("best: a forgiven miss doesn't end the run", best(hist("M".repeat(13) + "." + "MMM")), 16);
check("best: two missed days end it", best(hist("M".repeat(14) + ".." + "MMM")), 14);
check("best: today's run when it is the longest", best(hist("MM.." + "MMMMM")), 5);
check("best: today not yet met still counts yesterday's run", best(hist("MMMM.")), 4);
check("month: November to the 17th, then days to come", month(hist("MMsMM")), "b".repeat(12) + "MMgMM" + "f".repeat(13));
check("month: today pending is today, not a miss", month(hist("MMM.")), "b".repeat(13) + "MMMt" + "f".repeat(13));
check("month: a grace in a run that broke is drawn missed", month(hist("MM.MM..MM")), "b".repeat(8) + "MM.MM..MM" + "f".repeat(13));
// The calendar and Home's week strip draw every shared day alike: the
// first draft walked from every met day, and rang a day Home drew empty.
for (const [label, pattern] of [
  ["broke after a grace", "MM.MM..MM"],
  ["hindsight", "M".repeat(10) + "." + "MMMM" + "." + "M"],
  ["grace this week", "MMsMM"],
  ["today pending", "MMM."],
] as const) {
  const days = hist(pattern);
  const strip = week(days);
  const fromMonth = streakRecord(days, TODAY, 300)
    .month.filter((d) => d.date > addDays(TODAY, -7) && d.date <= TODAY)
    // Home draws a day before you started as an empty dot, as a miss.
    .map((d) => ({ met: "M", grace: "g", missed: ".", today: "t", future: "f", before: "." })[d.status])
    .join("");
  check(`month agrees with Home's week: ${label}`, fromMonth, strip.slice(-fromMonth.length));
}
// What a tap on a calendar day shows (components/day-sheet.tsx) rides on
// the month: only what the day's row holds, and nothing where it holds none.
{
  const days: Day[] = [
    { date: addDays(TODAY, -3), secondsListened: 900, goalSeconds: 600, playCount: 4, reciterCount: 2 },
    { date: addDays(TODAY, -2), secondsListened: 1200, goalSeconds: null, playCount: 0 },
    { date: addDays(TODAY, -1), secondsListened: 0, goalSeconds: 600, playCount: 1 },
  ];
  const m = streakRecord(days, TODAY, 300).month;
  const at = (n: number) => JSON.stringify({ ...m.find((d) => d.date === addDays(TODAY, n)), date: undefined, status: undefined });
  check("day: seconds, plays, goal and reciters carried", at(-3), '{"seconds":900,"plays":4,"reciters":2,"goalSeconds":600}');
  check("day: an old row carries no goal, no plays", at(-2), '{"seconds":1200}');
  check("day: started but nothing heard is plays alone", at(-1), '{"plays":1,"goalSeconds":600}');
  check("day: no row, nothing carried", at(-5), "{}");
  check("day: today with no row is judged by today's goal", at(0), '{"goalSeconds":300}');
  check("day: a day to come carries nothing", at(2), "{}");
}
check("month: 30 days in November", streakRecord([], TODAY, 300).month.length, 30);
check("month: starts on the 1st", streakRecord([], TODAY, 300).month[0].date, "2026-11-01");
// Every month back to the one joined in (the owner, Dec 11 2026), each by
// the same rules as this month, the day joined given or the first on record.
{
  const days = hist("M".repeat(40));
  const r = streakRecord(days, TODAY, 300);
  check("months: from the first day's month", r.months?.map((m) => m[0].date).join(" "), "2026-10-01 2026-11-01");
  check("months: the last is this month", JSON.stringify(r.months?.at(-1)), JSON.stringify(r.month));
  check("joined: the first day on record", r.joined, addDays(TODAY, -39));
  const early = streakRecord(days, TODAY, 300, "2026-08-18");
  check("joined: the account's own day when earlier", early.joined, "2026-08-18");
  check("months: back to August", early.months?.length, 4);
  check("months: before joining is its own", early.months?.[0].slice(15, 18).map((d) => d.status).join(" "), "before before missed");
  check("joined: a later account day loses to listening", streakRecord(days, TODAY, 300, "2026-11-10").joined, addDays(TODAY, -39));
  const yearEnd = streakRecord([], "2027-01-03", 300, "2026-12-20");
  check("months: across the new year", yearEnd.months?.map((m) => m[0].date).join(" "), "2026-12-01 2027-01-01");
  check("months: none joined = this month only", streakRecord([], TODAY, 300).months?.length, 1);
}
// The row is Sunday to Saturday (the owner, Dec 15 2026), built from the
// last seven days: today where it falls, the days after it still to come.
{
  const sw = (pattern: string, today: string, goal = 300) => {
    const n = pattern.length;
    const days = [...pattern].flatMap((c, i) =>
      c === "." ? [] : [{ date: addDays(today, i - (n - 1)), secondsListened: c === "M" ? goal + 60 : 120, goalSeconds: goal }],
    );
    const w = sundayWeek(computeStreak(days, today, goal).week);
    return w.map((d) => ({ met: "M", grace: "g", missed: ".", today: "t", future: "_" })[d.status]).join("") + " " + w.findIndex((d) => d.today);
  };
  // 2026-12-13 is a Sunday, 2026-12-19 a Saturday.
  check("sunday week: Sunday morning, a full week before", sw("MMMMMMs", "2026-12-13"), "t______ 0");
  check("sunday week: Sunday met", sw("MMMMMMMM", "2026-12-13"), "M______ 0");
  check("sunday week: Tuesday, met Sunday on", sw("....MMM", "2026-12-15"), "MMM____ 2");
  check("sunday week: Wednesday, not yet", sw("MMMMMs", "2026-12-16"), "MMMt___ 3");
  check("sunday week: Saturday, all met", sw("MMMMMMM", "2026-12-19"), "MMMMMMM 6");
  check("sunday week: Thursday, Monday forgiven", sw("MMMMsMMM", "2026-12-17"), "MgMMM__ 4");
  check("sunday week: Friday, broke Monday-Tuesday", sw("MMM..MMs", "2026-12-18"), "M..MMt_ 5");
  check("sunday week: the dates run Sunday to Saturday", sundayWeek(computeStreak([], "2026-12-16", 300).week).map((d) => d.date.slice(8)).join(" "), "13 14 15 16 17 18 19");
  check("sunday week: an empty view stays empty", sundayWeek([]).length, 0);
}

const t1 = Date.now();
check("best: 1,100 days", streakRecord(hist("M".repeat(1100)), TODAY, 300).bestDays, 1100);
check("record: 1,100 days under 200 ms", Date.now() - t1 < 200 ? "ok" : `${Date.now() - t1} ms`, "ok");

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
