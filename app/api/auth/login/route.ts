import { NextResponse } from "next/server";
import { countUsage } from "@/lib/usage-store";
import { crossSite } from "@/lib/cross-site";
import { z } from "zod";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  checkPassword,
  createSessionToken,
} from "@/lib/auth";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { findTesterByCode, resetIfTutorial } from "@/lib/testers";
import { circleInvite } from "@/lib/circles";
import { formatInviteCode, normalizeInviteCode } from "@/lib/invite-code";

export const runtime = "nodejs";

/**
 * A 303 to a path on this site, written relative. Built from req.url it came
 * back as whatever host the server thinks it is — localhost in development,
 * which sent a phone signing in at 127.0.0.1 to a different site with no
 * cookie. Browsers resolve a relative Location against the page they're on.
 */
function seeOther(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

const Body = z.object({ password: z.string().min(1) });

/** Same-site paths only, so a crafted `next` can't bounce anywhere else. */
function safeNext(value: unknown): string {
  const next = typeof value === "string" ? value : "";
  // Control characters too: browsers drop tabs and newlines from a URL, so
  // "/\t/evil.com" is "//evil.com" by the time it is followed.
  return next.startsWith("/") &&
    !next.startsWith("//") &&
    !next.includes("\\") &&
    !/[\u0000-\u001f\u007f]/.test(next)
    ? next
    : "/";
}

export async function POST(req: Request) {
  if (crossSite(req)) return NextResponse.json({ error: "Not from this site" }, { status: 403 });
  // A plain form post is the sign-in form submitted before its script loaded
  // (see components/login-form.tsx). It gets a redirect rather than JSON.
  const fromForm = (req.headers.get("content-type") ?? "").includes("form");
  let body: unknown = null;
  let next = "/";
  if (fromForm) {
    const form = await req.formData().catch(() => null);
    body = { password: String(form?.get("key") ?? form?.get("password") ?? "") };
    next = safeNext(form?.get("next"));
  } else {
    body = await req.json().catch(() => null);
  }

  const parsed = Body.safeParse(body);
  if (!parsed.success) {
    return fromForm
      ? seeOther(`/login?next=${encodeURIComponent(next)}&error=1`)
      : NextResponse.json({ error: "Password required" }, { status: 400 });
  }

  // Every attempt per address, refused before the password is even looked
  // at: limiting only wrong ones would still let a right guess through, so
  // it would stop nothing. Ten in ten minutes is far past any typo, and the
  // sleep below does nothing against guesses sent in parallel. The address
  // goes out to testers now.
  if (!rateLimit(`login:${clientKey(req)}`, 10, 600).ok) {
    return fromForm
      ? seeOther(`/login?next=${encodeURIComponent(next)}&error=limited`)
      : NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  }

  // The owner's password, else a tester's invite code typed in the same box:
  // the installed app on an iPhone doesn't share Safari's sign-in, so a tester
  // who opened their link in Safari still meets this screen there.
  const tester = checkPassword(parsed.data.password)
    ? null
    : await findTesterByCode(parsed.data.password);
  const session = checkPassword(parsed.data.password)
    ? ({ role: "admin", accountId: "owner" } as const)
    : tester
      ? ({ role: "listener", accountId: tester.id } as const)
      : null;
  if (!session) {
    // A circle's code in the sign-in boxes: a friend sent the invite and it
    // was pasted here. Its own page, where they can join.
    const circle = await circleInvite(parsed.data.password);
    if (circle) {
      const goto = `/c/${formatInviteCode(normalizeInviteCode(parsed.data.password)!)}`;
      return fromForm ? seeOther(goto) : NextResponse.json({ goto });
    }
    countUsage("signin:fail");
    // Blunt throttle: makes a brute-force attempt over the network impractical
    // without any extra state to keep.
    await new Promise((r) => setTimeout(r, 600));
    return fromForm
      ? seeOther(`/login?next=${encodeURIComponent(next)}&error=1`)
      : NextResponse.json({ error: "Incorrect password or code" }, { status: 401 });
  }

  // The tutorial account starts over on every sign-in (resetIfTutorial).
  // Counted for everyone at once (lib/usage-events.ts); the tutorial
  // account's sign-ins are the owner checking first-open, so not counted.
  if (tester && !(await resetIfTutorial(tester.id))) countUsage("signin:ok");

  const res = fromForm
    ? seeOther(next)
    : NextResponse.json({ ok: true, role: session.role });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(session.role, session.accountId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
