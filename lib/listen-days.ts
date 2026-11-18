import { prisma } from "@/lib/prisma";
import { computeStreak, DEFAULT_GOAL_SECONDS, GOAL_MINUTES, type StreakView } from "@/lib/streak";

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
 * Sets the goal from today on. Today's row takes it at once — the screen
 * shows today's stored goal, so updating only the setting left Home and the
 * picker on the old one until the next play report.
 */
export async function setGoalMinutes(
  accountId: string,
  minutes: number,
  today?: string,
): Promise<number> {
  if (!(GOAL_MINUTES as readonly number[]).includes(minutes)) {
    throw new Error("Not an offered goal");
  }
  const dailyGoalSeconds = minutes * 60;
  await prisma.account.update({ where: { id: accountId }, data: { dailyGoalSeconds } });
  if (today) {
    await prisma.listenDay.updateMany({
      where: { accountId, date: today },
      data: { goalSeconds: dailyGoalSeconds },
    });
  }
  return dailyGoalSeconds;
}

/**
 * Adds a report's listening to today and says whether *this* report is the
 * one that met the goal. The before-value is derived from what was just added
 * rather than read first: `increment` returns its own after-value, so two
 * devices reporting at once can't both see the crossing and both celebrate.
 */
export async function addListening(
  accountId: string,
  date: string,
  seconds: number,
  started: boolean,
): Promise<{ crossed: boolean }> {
  const goalSeconds = await getGoalSeconds(accountId);
  // The goal is written on every report, so today's row always carries the
  // one in force; past rows keep theirs (see lib/streak.ts).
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

  const before = day.secondsListened - seconds;
  return { crossed: before < goalSeconds && day.secondsListened >= goalSeconds };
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
      select: { date: true, secondsListened: true, goalSeconds: true },
    }),
    getGoalSeconds(accountId),
  ]);
  return computeStreak(days, today, goal);
}
