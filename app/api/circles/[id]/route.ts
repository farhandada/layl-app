import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, getCircleDays, renameCircle } from "@/lib/circles";
import { TIME_ZONE_COOKIE } from "@/lib/time-zone";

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
 * to anyone else, who learns nothing, not even that it exists. `date` is the
 * phone's today, as the streak routes take it; the zone is the `tz` cookie.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  const zone = new RegExp(`(?:^|;\\s*)${TIME_ZONE_COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "")?.[1];
  const days = await getCircleDays(accountId, id, date, zone);
  if (!days) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(days, { headers: { "Cache-Control": "private, no-store" } });
}
