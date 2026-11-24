/**
 * Hilal: the owner's view of how testers listen, as totals only.
 *
 * The owner's ask, Nov 23 2026: how long people listen on average, whether
 * they meet their goals, which reciters are heard most — "I don't
 * necessarily want to know like by person". So nothing here returns a name
 * or an account id, and the screen has no way to draw one. The owner's own
 * listening is left out: every figure is testers (`role: "listener"`).
 *
 * Built only on what is already stored (the Privacy screen promises no
 * more): ListenDay, ReciterListenDay, TrackState, Feedback. Two limits come
 * from that and are said on the screen rather than papered over:
 *   - Surahs are ranked by plays over all time. Minutes are kept per
 *     reciter per day, not per surah, and TrackState's play count has no date.
 *   - Days are each phone's own date (ListenDay's rule), compared with the
 *     owner's today. A tester a time zone ahead can count toward "today" an
 *     hour or two early; at this size that is noise.
 *
 * The arithmetic is lib/insights-summary.ts, held by `pnpm test:insights`.
 */
import { prisma } from "@/lib/prisma";
import { addDays, DEFAULT_GOAL_SECONDS } from "@/lib/streak";
import { summarize, type InsightRange, type Summary } from "@/lib/insights-summary";

export { INSIGHT_RANGES, parseRange, type InsightRange } from "@/lib/insights-summary";
import { surahName, SURAH_NAMES_ARABIC } from "@/lib/surahs";
import { isFeedbackKind, type FeedbackKind } from "@/lib/feedback";

export type Insights = Summary & {
  range: InsightRange;
  /** How many switched-on testers have each goal, most common first. */
  goals: { minutes: number; testers: number }[];
  reciters: {
    id: string;
    name: string;
    photoUrl: string | null;
    seconds: number;
  }[];
  surahs: { number: number; name: string; arabic: string; plays: number }[];
  feedback: {
    id: string;
    kind: FeedbackKind | null;
    message: string;
    createdAt: string;
  }[];
  feedbackCount: number;
};

/** Everything the Hilal screen draws, read fresh on every open. */
export async function getInsights(range: InsightRange, today: string): Promise<Insights> {
  const accounts = await prisma.account.findMany({
    where: { role: "listener" },
    select: { id: true, disabledAt: true, dailyGoalSeconds: true },
  });
  const ids = accounts.map((a) => a.id);
  const enabled = accounts.filter((a) => a.disabledAt === null);

  // Every tester day ever: one row per tester per day used, small enough to
  // take whole, which the streak needs anyway (lib/listen-days.ts does too).
  const [days, feedbackRows, feedbackCount, states] = await Promise.all([
    prisma.listenDay.findMany({
      where: { accountId: { in: ids } },
      select: {
        accountId: true,
        date: true,
        secondsListened: true,
        goalSeconds: true,
        playCount: true,
      },
    }),
    prisma.feedback.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, kind: true, message: true, createdAt: true },
    }),
    prisma.feedback.count(),
    prisma.trackState.findMany({
      where: { accountId: { in: ids }, playCount: { gt: 0 } },
      select: { playCount: true, track: { select: { surahNumber: true } } },
    }),
  ]);

  const summary = summarize({
    days,
    testers: enabled.map((a) => ({
      accountId: a.id,
      goalSeconds: a.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS,
    })),
    today,
    range,
  });

  const from = range === "today" ? today : range === "week" ? addDays(today, -6) : undefined;
  const reciterTotals = await prisma.reciterListenDay.groupBy({
    by: ["reciterId"],
    where: {
      accountId: { in: ids },
      ...(from ? { date: { gte: from, lte: today } } : {}),
    },
    _sum: { secondsListened: true },
    orderBy: { _sum: { secondsListened: "desc" } },
    take: 5,
  });
  const reciterRows = await prisma.reciter.findMany({
    where: { id: { in: reciterTotals.map((r) => r.reciterId) } },
    select: { id: true, name: true, photoUrl: true },
  });
  const reciterById = new Map(reciterRows.map((r) => [r.id, r]));
  const reciters = reciterTotals
    .map((r) => {
      const reciter = reciterById.get(r.reciterId);
      const seconds = r._sum.secondsListened ?? 0;
      return reciter && seconds > 0 ? { ...reciter, seconds } : null;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const plays = new Map<number, number>();
  for (const s of states) {
    const n = s.track.surahNumber;
    if (n) plays.set(n, (plays.get(n) ?? 0) + s.playCount);
  }
  const surahs = [...plays.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([number, count]) => ({
      number,
      name: surahName(number) ?? `Surah ${number}`,
      arabic: SURAH_NAMES_ARABIC[number - 1] ?? "",
      plays: count,
    }));

  const goalCounts = new Map<number, number>();
  for (const a of enabled) {
    const minutes = Math.round((a.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS) / 60);
    goalCounts.set(minutes, (goalCounts.get(minutes) ?? 0) + 1);
  }
  const goals = [...goalCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([minutes, testers]) => ({ minutes, testers }));

  return {
    ...summary,
    range,
    goals,
    reciters,
    surahs,
    feedback: feedbackRows.map((f) => ({
      id: f.id,
      kind: f.kind && isFeedbackKind(f.kind) ? f.kind : null,
      message: f.message,
      createdAt: f.createdAt.toISOString(),
    })),
    feedbackCount,
  };
}
