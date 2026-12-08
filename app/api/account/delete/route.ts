import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { forgetTester } from "@/lib/account-access";
import { SESSION_COOKIE } from "@/lib/auth";
import { dropFilesOf } from "@/lib/link-requests";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * A tester removing themself: Settings → Privacy → Delete my data.
 *
 * Until Nov 2026 only the owner could delete a tester. The owner's rule for
 * the first testers is that their data is theirs, and a thing that is yours
 * is a thing you can take back without asking somebody.
 *
 * Everything that carries their account goes with the row, by cascade:
 * favorites, playlists, follows, listening days, resume points, reminders,
 * Discover's counts. Feedback is the one table that doesn't cascade — it is
 * kept on purpose when the *owner* removes a tester, so what was said isn't
 * lost with them — and here it is deleted first, because it has their name
 * on it and "my data" that left their words behind would not be what the
 * button says. What stays is each recitation's play count, which has no name
 * on it.
 *
 * The account is whoever is signed in, never one the request names. The
 * owner's row can't be deleted from here or anywhere.
 */
export async function POST(req: Request) {
  const { role, accountId } = await requestAccount(req);
  if (role === "admin") {
    return NextResponse.json({ error: "The owner's account can't be deleted." }, { status: 403 });
  }
  // Files they sent that still wait leave storage before their rows do.
  await dropFilesOf(accountId);
  await prisma.$transaction([
    prisma.feedback.deleteMany({ where: { accountId } }),
    // A circle they were the only one in goes with them, as leaving would
    // take it (lib/circles.ts); their place in any other goes by cascade.
    prisma.circle.deleteMany({ where: { members: { every: { accountId } } } }),
    // role: "listener" so nothing here can ever reach the owner's row.
    prisma.account.deleteMany({ where: { id: accountId, role: "listener" } }),
  ]);
  // proxy.ts caches "is this tester still on" for a minute; dropped so the
  // deleted account is signed out everywhere now.
  forgetTester(accountId);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
