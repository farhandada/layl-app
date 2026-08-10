import { NextResponse } from "next/server";
import { getListeningStats } from "@/lib/queries";

export const runtime = "nodejs";

/**
 * Streak and weekly-total stats for the home page. Takes the caller's own
 * calendar date as a query param rather than computing "today" from the
 * server's clock — see getListeningStats for why that distinction matters.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }

  const stats = await getListeningStats(date);
  return NextResponse.json(stats);
}
