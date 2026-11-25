import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError, renameCircle } from "@/lib/circles";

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
