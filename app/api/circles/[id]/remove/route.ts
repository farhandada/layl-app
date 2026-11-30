import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, removeMember } from "@/lib/circles";

export const runtime = "nodejs";

/** Remove a member. Only for whoever started the circle (lib/circles.ts). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => null)) as { accountId?: unknown } | null;
  try {
    await removeMember(accountId, id, body?.accountId);
  } catch (err) {
    if (err instanceof CircleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  return NextResponse.json({ ok: true });
}
