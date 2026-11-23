import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from "@/lib/auth";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { findTesterForLink, spendInviteLink } from "@/lib/testers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/** Relative, for the reason the sign-in route gives: see its `seeOther`. */
function seeOther(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/**
 * The invite page's button (app/join/[code]/page.tsx): signs the tester in
 * and spends the link, so the next person to open it is sent to sign in with
 * a code instead. A POST, and only from that tap, because opening the link
 * is not a person choosing to join: Messages opens it on the *sender's*
 * phone to draw the preview bubble, which would spend every link before the
 * tester ever saw it.
 *
 * Counted against the same limit as typed sign-ins, since a link is a code in
 * a different place.
 */
export async function POST(req: Request, ctx: Ctx) {
  if (!rateLimit(`login:${clientKey(req)}`, 10, 600).ok) {
    return seeOther("/login?error=limited");
  }
  const { code } = await ctx.params;
  let tail = code;
  try {
    tail = decodeURIComponent(code);
  } catch {}
  const typed = inviteCodeFromLink(tail);
  const tester = typed ? await findTesterForLink(typed) : null;
  if (!tester) {
    await new Promise((r) => setTimeout(r, 600));
    return seeOther("/login?error=invite");
  }
  if (!(await spendInviteLink(tester.id))) return seeOther("/login?error=invite-used");
  // Not straight to Home: this phone may hold someone else's screens and
  // queue, and a redirect can't clear them. Home was then served from the
  // worker's cache as the owner had last seen it, and the player restored the
  // owner's queue and went on to report its position under the tester's
  // cookie. /joined clears what sign-in and sign-out clear, then goes home.
  const res = seeOther("/joined");
  res.cookies.set(SESSION_COOKIE, await createSessionToken("listener", tester.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
