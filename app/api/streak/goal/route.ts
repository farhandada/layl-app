import { NextResponse } from "next/server";
import { z } from "zod";
import { accountToday } from "@/lib/day-zone-store";
import { getStreak, setGoalMinutes } from "@/lib/listen-days";
import { requestAccount } from "@/lib/account";
import { GOAL_MINUTES } from "@/lib/streak";

export const runtime = "nodejs";

const Body = z.object({
  minutes: z.number().int(),
  /** The phone's own date, so today's row takes the new goal at once. */
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Sets the signed-in account's daily listening goal (Settings → Daily goal). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !(GOAL_MINUTES as readonly number[]).includes(parsed.data.minutes)) {
    return NextResponse.json({ error: `Pick one of ${GOAL_MINUTES.join(", ")} minutes.` }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  const localDate = await accountToday(accountId, parsed.data.localDate);
  const result = await setGoalMinutes(accountId, parsed.data.minutes, localDate);
  // Lowering the goal can meet today on the spot: the celebration plays now,
  // the way a play report that crosses the goal would have it.
  const streakEarned =
    (result.newlyMet || result.won) && localDate
      ? {
          streakDays: (await getStreak(accountId, localDate)).streakDays,
          ...(result.won ? { wonBack: true } : {}),
        }
      : undefined;
  return NextResponse.json({
    ok: true,
    goalSeconds: result.goalSeconds,
    startsTomorrow: result.startsTomorrow,
    ...(streakEarned ? { streakEarned } : {}),
  });
}
