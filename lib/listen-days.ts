import { prisma } from "@/lib/prisma";
import { dateKeyIn } from "@/lib/time-zone";
import { circleToday } from "@/lib/circle-day";
import { addDays, computeStreak, DEFAULT_GOAL_SECONDS, GOAL_MINUTES, streakRecord, winBackTarget, type ProfileStreak, type StreakView } from "@/lib/streak";

/**
 * Each account's listening days and goal, all in ListenDay keyed by account,
 * so nobody fills or breaks anyone else's streak. Until Nov 2026 testers had a
 * parallel table and the goal lived in a per-role one; there is now one shape
 * for everyone. The rules themselves are lib/streak.ts.
 */

export async function getGoalSeconds(accountId: string): Promise<number> {
  const row = await prisma.account.findUnique({
    where: { id: accountId },
    select: { dailyGoalSeconds: true },
  });
  return row?.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS;
}

/**
 * Sets the goal, and says when it starts.
 *
 * **A day already met stays met.** Raising the goal after hitting today's
 * used to rewrite today's row, so the day you'd just been celebrated for went
 * back to "25 min to go" and the streak dropped by one (Nov 2026). Now a met
 * day keeps the goal it was met under and the new one starts tomorrow; a day
 * not yet met takes the new goal at once — and if lowering it means today is
 * now met, `newlyMet` says so, so the celebration can play there and then
 * rather than never (it only fires on a play report's crossing).
 */
export async function setGoalMinutes(
  accountId: string,
  minutes: number,
  today?: string,
): Promise<{ goalSeconds: number; startsTomorrow: boolean; newlyMet: boolean; won: boolean }> {
  if (!(GOAL_MINUTES as readonly number[]).includes(minutes)) {
    throw new Error("Not an offered goal");
  }
  const dailyGoalSeconds = minutes * 60;
  const [previousGoal, row] = await Promise.all([
    getGoalSeconds(accountId),
    today
      ? prisma.listenDay.findUnique({
          where: { accountId_date: { accountId, date: today } },
          select: { secondsListened: true, goalSeconds: true, restoring: true },
        })
      : null,
  ]);
  await prisma.account.update({ where: { id: accountId }, data: { dailyGoalSeconds } });
  // The circles' day carries its goal too (the board's tick): changed under
  // the same rule as the phone's day below, a day already met keeps its own.
  await prisma.$executeRaw`
    UPDATE "CircleListenDay" SET "goalSeconds" = ${dailyGoalSeconds}
    WHERE "accountId" = ${accountId} AND "date" = ${circleToday()}
      AND "secondsListened" < COALESCE("goalSeconds", ${previousGoal})`;
  if (!today || !row) return { goalSeconds: dailyGoalSeconds, startsTomorrow: false, newlyMet: false, won: false };

  const metAlready = row.secondsListened >= (row.goalSeconds ?? previousGoal);
  if (metAlready) return { goalSeconds: dailyGoalSeconds, startsTomorrow: true, newlyMet: false, won: false };

  await prisma.listenDay.update({
    where: { accountId_date: { accountId, date: today } },
    data: { goalSeconds: dailyGoalSeconds },
  });
  // While a streak is being won back only the double is a moment.
  const won = row.restoring && row.secondsListened >= winBackTarget(dailyGoalSeconds);
  if (won) await winBack(accountId, today);
  return {
    goalSeconds: dailyGoalSeconds,
    startsTomorrow: false,
    newlyMet: !row.restoring && row.secondsListened >= dailyGoalSeconds,
    won,
  };
}

/** The day before `today` becomes a day of the streak. */
async function winBack(accountId: string, today: string): Promise<void> {
  const date = addDays(today, -1);
  await prisma.listenDay.upsert({
    where: { accountId_date: { accountId, date } },
    create: { accountId, date, wonBack: true },
    update: { wonBack: true },
  });
}

/**
 * Restore was tapped (app/api/streak/restore): today takes on the double.
 * Null when there is nothing to win back. What was listened before the tap
 * counts, so this can be the win itself; the total is the one this write
 * returned, so it and a listening report landing together can't both miss
 * the crossing.
 */
export async function restoreStreak(
  accountId: string,
  today: string,
): Promise<{ view: StreakView; won: boolean } | null> {
  const before = await getStreak(accountId, today);
  if (!before.winBack) return null;
  const { goalSeconds } = before;
  const day = await prisma.listenDay.upsert({
    where: { accountId_date: { accountId, date: today } },
    create: { accountId, date: today, goalSeconds, restoring: true },
    update: { goalSeconds, restoring: true },
    select: { secondsListened: true },
  });
  const won = day.secondsListened >= winBackTarget(goalSeconds);
  if (won) await winBack(accountId, today);
  return { view: await getStreak(accountId, today), won };
}

/**
 * Adds a report's listening to today and says whether *this* report is the
 * one that met the goal, or, once Restore has been tapped, the one that
 * reached the double and won yesterday back (`won`): the goal alone is then
 * no moment of its own. The before-value is derived from what was just added
 * rather than read first: `increment` returns its own after-value, so two
 * devices reporting at once can't both see the crossing and both celebrate.
 */
export async function addListening(
  accountId: string,
  date: string,
  seconds: number,
  started: boolean,
): Promise<{ crossed: boolean; won: boolean; secondsListened: number }> {
  const [accountGoal, existing] = await Promise.all([
    getGoalSeconds(accountId),
    prisma.listenDay.findUnique({
      where: { accountId_date: { accountId, date } },
      select: { secondsListened: true, goalSeconds: true },
    }),
  ]);
  // The goal is written on every report, so today's row carries the one in
  // force — except once today is met: a met day keeps the goal it was met
  // under (see setGoalMinutes), or a goal raised after the celebration would
  // be written back over it by the next report. Past rows keep theirs.
  const metAlready =
    existing !== null && existing.secondsListened >= (existing.goalSeconds ?? accountGoal);
  const goalSeconds = metAlready ? (existing.goalSeconds ?? accountGoal) : accountGoal;
  const day = await prisma.listenDay.upsert({
    where: { accountId_date: { accountId, date } },
    create: {
      accountId,
      date,
      playCount: started ? 1 : 0,
      secondsListened: seconds,
      goalSeconds,
    },
    update: {
      ...(started ? { playCount: { increment: 1 } } : {}),
      ...(seconds > 0 ? { secondsListened: { increment: seconds } } : {}),
      goalSeconds,
    },
  });

  // The same seconds on the circles' day (lib/circle-day.ts). One statement,
  // so two phones reporting at once can't lose each other's, and a day
  // already met keeps the goal it was met under, as the row above does.
  if (seconds > 0) {
    await prisma.$executeRaw`
      INSERT INTO "CircleListenDay" ("accountId", "date", "secondsListened", "goalSeconds")
      VALUES (${accountId}, ${circleToday()}, ${seconds}, ${accountGoal})
      ON CONFLICT ("accountId", "date") DO UPDATE SET
        "goalSeconds" = CASE
          WHEN "CircleListenDay"."secondsListened" >= COALESCE("CircleListenDay"."goalSeconds", EXCLUDED."goalSeconds")
          THEN "CircleListenDay"."goalSeconds"
          ELSE EXCLUDED."goalSeconds"
        END,
        "secondsListened" = "CircleListenDay"."secondsListened" + EXCLUDED."secondsListened"`;
  }

  const before = day.secondsListened - seconds;
  const bar = day.restoring ? winBackTarget(goalSeconds) : goalSeconds;
  const crossed = before < bar && day.secondsListened >= bar;
  const won = crossed && day.restoring;
  if (won) await winBack(accountId, date);
  return {
    crossed,
    won,
    // Sent back on the report so the phone's figure for today is the
    // server's own, with nothing read for it (lib/today-listening.ts).
    secondsListened: day.secondsListened,
  };
}

/**
 * The streak as the phone draws it. Reads every row of this account — one per
 * day the app has been used, small enough to take whole rather than guess how
 * far back a streak reaches.
 */
export async function getStreak(accountId: string, today: string): Promise<StreakView> {
  const [days, goal] = await Promise.all([
    prisma.listenDay.findMany({
      where: { accountId },
      select: { date: true, secondsListened: true, goalSeconds: true, forgiven: true, wonBack: true, restoring: true },
    }),
    getGoalSeconds(accountId),
  ]);
  return computeStreak(days, today, goal);
}

/** One read of the days for both, so the two can never disagree. */
export async function getProfileStreak(accountId: string, today: string, zone?: string): Promise<ProfileStreak> {
  const [rows, goal, account, byReciter] = await Promise.all([
    prisma.listenDay.findMany({
      where: { accountId },
      select: { date: true, secondsListened: true, goalSeconds: true, forgiven: true, wonBack: true, restoring: true, playCount: true },
    }),
    getGoalSeconds(accountId),
    prisma.account.findUnique({ where: { id: accountId }, select: { createdAt: true } }),
    // How many reciters each day holds, by getDayReciters' own filter, so the
    // day sheet keeps exactly the rows that route then fills.
    prisma.reciterListenDay.groupBy({
      by: ["date"],
      where: { accountId, ...DAY_RECITER },
      _count: { _all: true },
    }),
  ]);
  const reciterCount = new Map(byReciter.map((r) => [r.date, r._count._all]));
  const days = rows.map((d) => ({ ...d, reciterCount: reciterCount.get(d.date) }));
  // The calendar goes back to the day the account was made (the owner,
  // Dec 11 2026), on the phone's dates; streakRecord takes the first day
  // listened instead where that is earlier.
  const joined = account ? (dateKeyIn(zone, account.createdAt) ?? account.createdAt.toISOString().slice(0, 10)) : undefined;
  return { streakDays: computeStreak(days, today, goal).streakDays, record: streakRecord(days, today, goal, joined) };
}

/**
 * A reciter counts toward a day once heard for a minute, as Most listened
 * ranks no one under one (lib/queries.ts): a recitation skipped past showed
 * as a row of "1 sec". One filter for the rows and for their count, which
 * must agree or the sheet's kept height is wrong. A reciter since taken off
 * the library is left out.
 */
const DAY_RECITER = { secondsListened: { gte: 60 }, reciter: { hiddenAt: null } } as const;

export type DayReciter = { id: string; name: string; photoUrl: string | null; seconds: number };

/**
 * Whose recitation one day's listening was, most first: the account
 * calendar's day sheet (components/day-sheet.tsx). This account's own rows
 * for that one date, by DAY_RECITER; the day's total, which is ListenDay's,
 * still counts everyone's time.
 */
export async function getDayReciters(accountId: string, date: string): Promise<DayReciter[]> {
  const rows = await prisma.reciterListenDay.findMany({
    where: { accountId, date, ...DAY_RECITER },
    select: { secondsListened: true, reciter: { select: { id: true, name: true, photoUrl: true } } },
    orderBy: { secondsListened: "desc" },
  });
  return rows.map((r) => ({ ...r.reciter, seconds: r.secondsListened }));
}
