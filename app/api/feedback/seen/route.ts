import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { markFeedbackSeen } from "@/lib/my-feedback";

export const runtime = "nodejs";

/**
 * A tester opened Your feedback (app/(app)/account/feedback): what the owner
 * changed so far is seen, and Home's dot goes. Their own rows only. Asked
 * by the page once it is on screen, so a prefetch never clears it.
 */
export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await markFeedbackSeen(accountId);
  return NextResponse.json({ ok: true });
}
