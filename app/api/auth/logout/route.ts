import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { crossSite } from "@/lib/cross-site";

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

export async function POST(req: Request) {
  if (crossSite(req)) return NextResponse.json({ error: "Not from this site" }, { status: 403 });
  // A plain form post (no script) wants a page, not `{"ok":true}` on a blank
  // screen, which is what the sidebar's old form got.
  const fromForm = (req.headers.get("content-type") ?? "").includes("form");
  const res = fromForm
    ? seeOther("/login")
    : NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
