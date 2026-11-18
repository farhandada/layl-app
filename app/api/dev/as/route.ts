import { NextResponse } from "next/server";
import { OWNER_ACCOUNT_ID, SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEV_TESTER_NAME = "Dev tester";

/**
 * Signs this browser in as the owner or as a tester, with no password, for
 * checking both views while building:
 *
 *   http://localhost:3000/api/dev/as?role=tester   (or role=owner)
 *
 * The same in the iOS Simulator's Safari. A tester called "Dev tester" is
 * made on first use and kept, so its hearts and streak carry between runs.
 *
 * Exists only under `next dev`: a production build answers 404, and proxy.ts
 * only lets it past sign-in in development. It must not be reachable from the
 * network, or anyone on the same wifi could sign in as the owner — so
 * `pnpm dev` binds to localhost (package.json), and this also refuses a
 * caller whose address isn't this machine's.
 */
export async function GET(req: Request) {
  if (process.env.NODE_ENV !== "development") {
    return new NextResponse(null, { status: 404 });
  }
  // Next's dev server fills x-forwarded-for with the caller's address, so a
  // request from elsewhere on the network arrives as "::ffff:192.168.…". It
  // keeps one the caller sent, though, so this alone could be forged — which
  // is why `pnpm dev` listens on localhost only and this is the second check.
  const from = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim());
  const loopback = ["::1", "127.0.0.1", "::ffff:127.0.0.1"];
  if (from.length === 0 || !from.every((a) => loopback.includes(a))) {
    return new NextResponse(null, { status: 404 });
  }

  const role = new URL(req.url).searchParams.get("role") === "tester" ? "listener" : "admin";
  let accountId = OWNER_ACCOUNT_ID;
  if (role === "listener") {
    const existing = await prisma.account.findFirst({
      where: { name: DEV_TESTER_NAME, role: "listener" },
    });
    const tester =
      existing ??
      (await prisma.account.create({ data: { name: DEV_TESTER_NAME, role: "listener" } }));
    if (tester.disabledAt) {
      await prisma.account.update({ where: { id: tester.id }, data: { disabledAt: null } });
    }
    accountId = tester.id;
  }

  const res = new NextResponse(null, { status: 303, headers: { Location: "/" } });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(role, accountId), {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
