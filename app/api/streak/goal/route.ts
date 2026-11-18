import { NextResponse } from "next/server";
import { z } from "zod";
import { setGoalMinutes } from "@/lib/listen-days";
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
  const goalSeconds = await setGoalMinutes(
    (await requestAccount(req)).accountId,
    parsed.data.minutes,
    parsed.data.localDate,
  );
  return NextResponse.json({ ok: true, goalSeconds });
}
