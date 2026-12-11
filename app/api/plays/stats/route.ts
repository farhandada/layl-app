import { NextResponse } from "next/server";
import { getProfileStreak, getStreak } from "@/lib/listen-days";
import { requestAccount } from "@/lib/account";
import { TIME_ZONE_COOKIE } from "@/lib/time-zone";

export const runtime = "nodejs";

/**
 * The signed-in account's streak, today's progress toward its goal, and the
 * last seven days — for Home's moon card and the account screen. Takes the
 * phone's own calendar date: the server's clock may be in another timezone,
 * and "today" is the listener's. `?record=1` answers the account screen
 * instead: the streak, its best and this month (lib/streak.ts streakRecord),
 * kept off Home's half-minute refresh, which has no use for them.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  if (new URL(req.url).searchParams.get("record") === "1") {
    const zone = new RegExp(`(?:^|;\\s*)${TIME_ZONE_COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "")?.[1];
    return NextResponse.json(await getProfileStreak(accountId, date, zone));
  }
  return NextResponse.json(await getStreak(accountId, date));
}
