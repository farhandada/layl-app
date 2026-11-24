import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";

/**
 * The second lock on an owner-only route: null for the owner, else the
 * response to send (401 signed out, 403 a tester).
 *
 * proxy.ts is the first, and on its own it holds: it runs on the server for
 * every request and refuses testers /api/admin and every write not in
 * TESTER_WRITES. This is here so that one future mistake in that gate — a
 * matcher that skips a path, a write pattern written too loosely — opens no
 * admin route. The security audit of Nov 23 2026 found every owner-only route
 * relied on the gate alone; the owner asked for this one fix of five ("up to
 * you"), testers being friends.
 *
 *   const denied = await ownerOnly(req);
 *   if (denied) return denied;
 */
export async function ownerOnly(req: Request): Promise<NextResponse | null> {
  const { role, accountId } = await requestAccount(req);
  if (role === "admin") return null;
  if (accountId === "-") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ error: "Only the owner can do this" }, { status: 403 });
}
