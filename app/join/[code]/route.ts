import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from "@/lib/auth";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { findTesterByCode } from "@/lib/testers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/** Relative, for the reason the sign-in route gives: see its `seeOther`. */
function seeOther(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/**
 * A tester's invite link: opening it signs them in as themselves and lands on
 * Home. Works on every device they open it on, until the owner switches them
 * off — then it lands on sign-in saying so, and the code typed there fails
 * the same way.
 *
 * Counted against the same limit as typed sign-ins, since a link is a code in
 * a different place.
 */
export async function GET(req: Request, ctx: Ctx) {
  if (!rateLimit(`login:${clientKey(req)}`, 10, 600).ok) {
    return seeOther("/login?error=limited");
  }
  const { code } = await ctx.params;
  // Whatever a messaging app glued onto the link is dropped, not refused:
  // see inviteCodeFromLink. A tail that can't be decoded is read as it came.
  let tail = code;
  try {
    tail = decodeURIComponent(code);
  } catch {}
  const typed = inviteCodeFromLink(tail);
  const tester = typed ? await findTesterByCode(typed) : null;
  if (!tester) {
    await new Promise((r) => setTimeout(r, 600));
    return seeOther("/login?error=invite");
  }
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
