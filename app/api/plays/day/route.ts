import { NextResponse } from "next/server";
import { getDayReciters } from "@/lib/listen-days";
import { requestAccount } from "@/lib/account";

export const runtime = "nodejs";

/**
 * One day of the signed-in account's own listening, by reciter: what the
 * account calendar's day sheet adds to the figures the calendar already
 * holds (components/day-sheet.tsx). `date` is the phone's own calendar date,
 * the key ListenDay and ReciterListenDay are written under.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  return NextResponse.json({ reciters: await getDayReciters(accountId, date) });
}
