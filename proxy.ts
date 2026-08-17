import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * Password-gates the whole app. This is Next 16's `proxy` convention — the
 * former `middleware.ts`. It runs on the Edge runtime, so it may only import
 * lib/auth (Web Crypto) — never Prisma or the storage adapter.
 */

// Paths reachable without a session. The PWA files must stay public or iOS
// cannot install the app from the home screen.
const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/manifest.webmanifest",
  "/sw.js",
  "/favicon.ico",
  // Carved out deliberately: a way for someone other than the admin to leave
  // a note without the rest of the library — a password-gated single-user
  // app — ever opening up. See app/suggest/page.tsx.
  "/suggest",
  "/api/suggestions",
];

function isPublic(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  return pathname.startsWith("/icons/");
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (isPublic(pathname)) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (await verifySessionToken(token)) return NextResponse.next();

  // API callers get a status they can branch on; page loads get redirected.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", req.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // Everything except Next's own build output and static asset requests.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
