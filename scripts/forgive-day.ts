/**
 * Forgives one missed day by hand: it is drawn clouded and the streak carries
 * on over it, without spending the week's own grace (`Day.forgiven`,
 * lib/streak.ts). Only when the owner asks for someone (Dec 29 2026). No
 * listening is written: the day's minutes stay what they were.
 *
 *   pnpm streak:forgive <account name> [--apply]
 *
 * It finds the day itself, the one miss the streak broke on, and says only
 * whether forgiving it brings the streak back: never a date, a length or a
 * minute, which are that person's own (CLAUDE.md, "The owner never sees one
 * person's listening"). A day whose goal was met is never touched.
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { friendStreak } from "@/lib/friend-streak";
import { circleToday } from "@/lib/circle-day";
import { dateKeyIn } from "@/lib/time-zone";
import { addDays, met } from "@/lib/streak";

/** How far back a break is still one to mend. */
const LOOK_BACK_DAYS = 14;

async function main() {
  const apply = process.argv.includes("--apply");
  const name = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!name) throw new Error("Whose? pnpm streak:forgive <account name> [--apply]");
  const accounts = await prisma.account.findMany({
    where: { name: { startsWith: name, mode: "insensitive" }, disabledAt: null },
    select: { id: true, dailyGoalSeconds: true },
  });
  if (accounts.length !== 1) throw new Error(`${accounts.length} accounts start with that name`);
  const [{ id: accountId, dailyGoalSeconds: goal }] = accounts;

  const sub = await prisma.pushSubscription.findFirst({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    select: { timeZone: true },
  });
  const at = { zoneToday: dateKeyIn(sub?.timeZone), circleDay: circleToday() };
  const today = at.zoneToday ?? at.circleDay;
  const read = () =>
    prisma.listenDay.findMany({
      where: { accountId },
      select: { date: true, secondsListened: true, goalSeconds: true, forgiven: true, wonBack: true },
    });
  const days = await read();
  const now = friendStreak(days, goal, at).streakDays;

  let best: { date: string; streakDays: number } | null = null;
  for (let i = 1; i <= LOOK_BACK_DAYS; i++) {
    const date = addDays(today, -i);
    const row = days.find((d) => d.date === date);
    if (met(row) || row?.forgiven) continue;
    const tried = [
      ...days.filter((d) => d.date !== date),
      { date, secondsListened: 0, goalSeconds: null, ...row, forgiven: true },
    ];
    const { streakDays } = friendStreak(tried, goal, at);
    // Ties go to the older day: the newer miss is the one the week's own
    // grace already covers.
    if (streakDays > now && streakDays >= (best?.streakDays ?? 0)) best = { date, streakDays };
  }
  if (!best) return console.log("Forgiving one day would not bring a streak back. Nothing written.");
  if (!apply) return console.log("Forgiving one day brings the streak back. Run again with --apply.");

  await prisma.listenDay.upsert({
    where: { accountId_date: { accountId, date: best.date } },
    create: { accountId, date: best.date, forgiven: true },
    update: { forgiven: true },
  });
  const after = friendStreak(await read(), goal, at).streakDays;
  console.log(after === best.streakDays ? "Done: the streak is back." : "Written, but the streak did not come back as expected.");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
