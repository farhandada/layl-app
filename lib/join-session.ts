import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from "@/lib/auth";

/**
 * A 303 to `path`, relative, for the reason the sign-in route gives (see its
 * `seeOther`): behind Caddy the request's own origin is the container's.
 */
export function seeOther(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/**
 * Signs a tester in from an invite tap and sends the phone through /joined,
 * which clears the last person's cached screens and queue before Home. One
 * copy for a tester's own link (app/join/[code]/go) and a group's names
 * (app/g/[code]/go), so the cookie is set one way.
 */
export async function joinedAs(accountId: string, path = "/joined") {
  const res = seeOther(path);
  res.cookies.set(SESSION_COOKIE, await createSessionToken("listener", accountId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
