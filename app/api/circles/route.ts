import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, createCircle } from "@/lib/circles";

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
