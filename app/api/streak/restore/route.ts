import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { accountToday } from "@/lib/day-zone-store";
import { restoreStreak } from "@/lib/listen-days";

export const runtime = "nodejs";

const Body = z.object({
  /** The phone's date, for an account with no zone yet (lib/day-zone.ts). */
  localDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/**
 * "Restore 12 days": today takes on double the goal to win back the streak
 * lost yesterday (lib/streak.ts, WinBack). Tapped twice it changes nothing.
 * 409 when there is nothing to win back: the day turned over under an open
 * screen, or it was already won on another phone.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const { accountId } = await requestAccount(req);
  const today = await accountToday(accountId, parsed.data.localDate);
  if (!today) return NextResponse.json({ error: "No date" }, { status: 400 });
  const restored = await restoreStreak(accountId, today);
  if (!restored) return NextResponse.json({ error: "Nothing to restore" }, { status: 409 });
  return NextResponse.json({
    view: restored.view,
    ...(restored.won ? { streakEarned: { streakDays: restored.view.streakDays, wonBack: true } } : {}),
  });
}
