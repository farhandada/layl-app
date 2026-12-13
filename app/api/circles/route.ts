import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, createCircle, getMyCircles } from "@/lib/circles";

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
 * Only circles the caller is in. `date` is the phone's today.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  return NextResponse.json(await getMyCircles(accountId, date), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
