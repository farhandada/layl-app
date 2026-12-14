import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, createCircle, getMyCircles } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";

export const runtime = "nodejs";

/** Make a circle with the signed-in account as its first member (lib/circles.ts). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const { accountId } = await requestAccount(req);
  try {
    return NextResponse.json(await createCircle(accountId, body?.name));
  } catch (err) {
    if (err instanceof CircleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

/**
 * Home's circle rows (getMyCircles), for Home to keep current while it is
 * open and something plays (components/circle-rows.tsx): Home stays mounted
 * while you listen, and its "You're 2nd" was the place it was drawn with.
 * Only circles the caller is in, on the circles' own day (lib/circle-day.ts);
 * the `date` a phone still sends is not used.
 */
export async function GET(req: Request) {
  const { accountId } = await requestAccount(req);
  return NextResponse.json(await getMyCircles(accountId, circleToday()), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
