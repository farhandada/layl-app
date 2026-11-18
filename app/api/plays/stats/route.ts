import { NextResponse } from "next/server";
import { getStreak } from "@/lib/listen-days";
import { requestAccount } from "@/lib/account";

export const runtime = "nodejs";

/**
 * The signed-in account's streak, today's progress toward its goal, and the
 * last seven days — for Home's moon card and the account screen. Takes the
 * phone's own calendar date: the server's clock may be in another timezone,
 * and "today" is the listener's.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  return NextResponse.json(await getStreak((await requestAccount(req)).accountId, date));
}
