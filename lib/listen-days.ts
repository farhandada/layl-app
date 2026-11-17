import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/auth";
import { computeStreak, DEFAULT_GOAL_SECONDS, GOAL_MINUTES, type StreakView } from "@/lib/streak";

/**
 * Each sign-in's own listening days and goal: the owner's in ListenDay, as
 * always, and testers' in TesterListenDay, so neither fills or breaks the
 * other's streak. The rules themselves are lib/streak.ts.
 */

export async function getGoalSeconds(account: Role): Promise<number> {
  const row = await prisma.accountSetting.findUnique({ where: { account } });
  return row?.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS;
}

/**
 * Sets the goal from today on. Today's row takes it at once — the screen
 * shows today's stored goal, so updating only the setting left Home and the
 * picker on the old one until the next play report.
 */
export async function setGoalMinutes(
  account: Role,
  minutes: number,
  today?: string,
): Promise<number> {
  if (!(GOAL_MINUTES as readonly number[]).includes(minutes)) {
    throw new Error("Not an offered goal");
  }
  const dailyGoalSeconds = minutes * 60;
  await prisma.accountSetting.upsert({
    where: { account },
    create: { account, dailyGoalSeconds },
    update: { dailyGoalSeconds },
  });
  if (today) {
    const where = { date: today };
    const data = { goalSeconds: dailyGoalSeconds };
    if (account === "admin") await prisma.listenDay.updateMany({ where, data });
    else await prisma.testerListenDay.updateMany({ where, data });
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
  account: Role,
  date: string,
  seconds: number,
  started: boolean,
): Promise<{ crossed: boolean }> {
  const goalSeconds = await getGoalSeconds(account);
  const create = {
    date,
    playCount: started ? 1 : 0,
    secondsListened: seconds,
    goalSeconds,
  };
  // The goal is written on every report, so today's row always carries the
  // one in force; past rows keep theirs (see lib/streak.ts).
  const update = {
    ...(started ? { playCount: { increment: 1 } } : {}),
    ...(seconds > 0 ? { secondsListened: { increment: seconds } } : {}),
    goalSeconds,
  };
  const day =
    account === "admin"
      ? await prisma.listenDay.upsert({ where: { date }, create, update })
      : await prisma.testerListenDay.upsert({ where: { date }, create, update });

  const before = day.secondsListened - seconds;
  return { crossed: before < goalSeconds && day.secondsListened >= goalSeconds };
}

/**
 * The streak as the phone draws it. Reads every row — one per day the app
 * has been used, small enough to take whole rather than guess how far back a
 * streak reaches.
 */
export async function getStreak(account: Role, today: string): Promise<StreakView> {
  const select = { date: true, secondsListened: true, goalSeconds: true } as const;
  const [days, goal] = await Promise.all([
    account === "admin"
      ? prisma.listenDay.findMany({ select })
      : prisma.testerListenDay.findMany({ select }),
    getGoalSeconds(account),
  ]);
  return computeStreak(days, today, goal);
}
