/**
 * Who is asking, for anything that reads or writes one person's data.
 *
 * This is the seam that makes a feature per-person by default: a route or a
 * query takes the account from here and filters on it, and the owner and
 * every tester get their own hearts, playlists, streak, resume points and
 * stats with no second code path. Whether a tester may make the request at
 * all is proxy.ts's job, and is already settled by the time this runs.
 *
 * Read from the signed cookie alone — no database — since proxy.ts has
 * already checked a tester is switched on. `currentAccount()` is for server
 * components; route handlers pass their request to `requestAccount()`, which
 * is also what lets `pnpm test:accounts` call a handler directly.
 */
import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { OWNER_ACCOUNT_ID, SESSION_COOKIE, sessionFrom, type Session } from "@/lib/auth";
import { formatInviteCode } from "@/lib/invite-code";

export { OWNER_ACCOUNT_ID };
export type { Session };

/** Signed out reads as nobody's: a query filtered on it finds nothing. */
const NOBODY: Session = { role: "listener", accountId: "-" };

export async function currentAccount(): Promise<Session> {
  let token: string | undefined;
  try {
    token = (await cookies()).get(SESSION_COOKIE)?.value;
  } catch (err) {
    // Inside Next, whatever cookies() throws is Next's to handle — while
    // prerendering it throws to mark the page dynamic, and swallowed here a
    // page that isn't force-dynamic would be rendered once, as the owner, and
    // that copy served to everyone. Next sets NEXT_RUNTIME in every server
    // bundle; a script run with tsx (pnpm test:drafts and the like) has none,
    // and is the owner reading their own library.
    if (process.env.NEXT_RUNTIME) throw err;
    return { role: "admin", accountId: OWNER_ACCOUNT_ID };
  }
  return (await sessionFrom(token)) ?? NOBODY;
}

export async function requestAccount(req: Request): Promise<Session> {
  const header = req.headers.get("cookie") ?? "";
  const match = header
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  const token = match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : null;
  return (await sessionFrom(token)) ?? NOBODY;
}

/**
 * The account with its name and chosen picture, for drawing who you are. One
 * lookup per request (React's cache). The owner's name is fixed and stays
 * null; their picture is their own to pick like anyone's, which is why the
 * owner is looked up now too (it used to be skipped).
 */
export const currentProfile = cache(
  async (): Promise<Session & { name: string | null; avatar: string | null; createdAt: Date | null }> => {
    const session = await currentAccount();
    const row = await prisma.account
      .findUnique({ where: { id: session.accountId }, select: { name: true, avatar: true, createdAt: true } })
      .catch(() => null);
    return {
      ...session,
      name: session.role === "admin" ? null : (row?.name ?? null),
      avatar: row?.avatar ?? null,
      createdAt: row?.createdAt ?? null,
    };
  },
);

/**
 * The signed-in tester's own sign-in code, written the way the invite wrote
 * it ("K7QM-2XPA"); null for the owner. Looked up by the signed-in account,
 * never by anything a request names. Settings shows it, and so does the last
 * step of first-open, since the Home Screen app signs in again with it.
 */
export async function currentInviteCode(): Promise<string | null> {
  const { role, accountId } = await currentAccount();
  if (role === "admin") return null;
  return prisma.account
    .findUnique({ where: { id: accountId }, select: { inviteCode: true } })
    .then((row) => (row?.inviteCode ? formatInviteCode(row.inviteCode) : null))
    .catch(() => null);
}
