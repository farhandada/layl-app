import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";

/**
 * Password-gates the whole app. This is Next 16's `proxy` convention — the
 * former `middleware.ts`. It runs on the Edge runtime, so it may only import
 * lib/auth (Web Crypto) — never Prisma or the storage adapter. lib/suggestions
 * is safe on the same terms: it is constants and nothing else, which is the
 * reason that file exists apart from the route that writes them.
 */

// Paths reachable without a session. The PWA files must stay public or iOS
// cannot install the app from the home screen.
const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/manifest.webmanifest",
  "/sw.js",
  "/favicon.ico",
  // The lock screen's artwork. iOS fetches it with no cookies, so behind the
  // gate it never loaded. Public here, and still not open: the route answers
  // only for an address signed by lib/artwork-url.ts, which only a signed-in
  // page is given.
  "/api/artwork",
  // Carved out deliberately: a way for someone other than the admin to leave
  // a note without the rest of the library — a password-gated single-user
  // app — ever opening up. See app/suggest/page.tsx.
  //
  // The carve-out closes with the feature. Both paths 404 while it's off
  // anyway, so this changes who sees that rather than whether it happens —
  // but a public exception to the gate shouldn't outlive its reason.
  ...(SUGGESTIONS_ENABLED ? ["/suggest", "/api/suggestions"] : []),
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
