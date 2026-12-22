import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { FriendError, addFriendByCode, removeFriend } from "@/lib/friends";

export const runtime = "nodejs";

const refused = (err: unknown) => {
  if (err instanceof FriendError) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
};

/** Become friends with whoever's friend link this code is from. Already friends is a no-op. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const { accountId } = await requestAccount(req);
  try {
    return NextResponse.json(await addFriendByCode(accountId, body?.code));
  } catch (err) {
    return refused(err);
  }
}

/** Remove a friend who came by link; only ever the caller's own friendship. */
export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const { accountId } = await requestAccount(req);
  try {
    await removeFriend(accountId, body?.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return refused(err);
  }
}
