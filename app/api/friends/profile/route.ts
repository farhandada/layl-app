import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { markProfileNotice, setShowProfile } from "@/lib/friends";

export const runtime = "nodejs";

/**
 * The caller's own "Show my profile" switch, and that they have seen what
 * friends see (the one-time sheet's Done). Only ever their own account.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { show?: unknown; seen?: unknown } | null;
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Sign in" }, { status: 401 });
  if (typeof body?.show === "boolean") await setShowProfile(accountId, body.show);
  if (body?.seen === true) await markProfileNotice(accountId);
  return NextResponse.json({ ok: true });
}
