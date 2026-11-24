import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { leaveCircle } from "@/lib/circles";

export const runtime = "nodejs";

/** Leave a circle. Only ever the caller's own membership. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await requestAccount(req);
  await leaveCircle(accountId, id);
  return NextResponse.json({ ok: true });
}
