import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { FriendError, ensureFriendCode } from "@/lib/friends";

export const runtime = "nodejs";

/** The caller's own friend link code, made on the first ask. A POST: it writes. */
export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  try {
    return NextResponse.json({ code: await ensureFriendCode(accountId) });
  } catch (err) {
    if (err instanceof FriendError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
