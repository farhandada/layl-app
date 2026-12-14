import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, getCircleDays, renameCircle } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";

export const runtime = "nodejs";

/** Rename a circle; members only (lib/circles.ts). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const { accountId } = await requestAccount(req);
  try {
    return NextResponse.json(await renameCircle(accountId, id, body?.name));
  } catch (err) {
    if (err instanceof CircleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

/**
 * The Day by day sheet's history (getCircleDays): members only, and a 404
 * to anyone else, who learns nothing, not even that it exists. The day is
 * the circles' own (lib/circle-day.ts); the `date` a phone still sends is
 * not used.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await requestAccount(req);
  const days = await getCircleDays(accountId, id, circleToday());
  if (!days) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(days, { headers: { "Cache-Control": "private, no-store" } });
}
