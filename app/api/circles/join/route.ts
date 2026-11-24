import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, joinCircle } from "@/lib/circles";

export const runtime = "nodejs";

/** Join a circle by its invite code. Joining one already joined is a no-op. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const { accountId } = await requestAccount(req);
  try {
    return NextResponse.json(await joinCircle(accountId, body?.code));
  } catch (err) {
    if (err instanceof CircleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
