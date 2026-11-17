import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  createSessionToken,
  sessionRole,
  type Role,
} from "@/lib/auth";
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
  // Launch screens, for the same reason as the icons: iOS reads them when the
  // app is added to the home screen, which can happen signed out.
  return pathname.startsWith("/icons/") || pathname.startsWith("/splash/");
}

/**
 * Keeps a signed-in phone signed in while it's used. The cookie lasted
 * SESSION_MAX_AGE from sign-in and was never renewed, so a month after
 * signing in, cached screens still opened and audio still played from R2,
 * but every play report was refused: the streak, listening time and resume
 * position silently stopped. Past halfway, any request reissues it.
 */
async function renew(res: NextResponse, token: string, role: Role): Promise<NextResponse> {
  const expiry = Number(token.split(".")[0]);
  if (!Number.isFinite(expiry) || expiry - Date.now() > (SESSION_MAX_AGE * 1000) / 2) return res;
  res.cookies.set(SESSION_COOKIE, await createSessionToken(role), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (isPublic(pathname)) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const role = await sessionRole(token);
  if (role === "admin") return renew(NextResponse.next(), token!, role);
  if (role === "listener") return renew(listenerGate(req), token!, role);

  // API callers get a status they can branch on; page loads get redirected.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", req.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(loginUrl);
}

/**
 * What a tester signed in with LISTENER_PASSWORD may do: read and play.
 *
 * Enforced here rather than by hiding buttons, because a hidden button is not
 * a permission — the request can be made without the page. Every write is
 * refused except signing out, with two quiet exceptions:
 *
 * - `POST /api/plays` goes through. The route records a tester's listening
 *   for their own streak only and leaves the owner's play counts, resume
 *   position and reciter tallies alone (app/api/plays/route.ts). Until Nov
 *   2026 it was answered 200 here and dropped, which kept those safe but
 *   gave testers no streak.
 * - `POST /api/streak/goal` goes through: the daily goal is per sign-in, and
 *   a tester's is theirs to set.
 * - Pages under /admin redirect home rather than showing an error a tester
 *   can do nothing about.
 */
function listenerGate(req: NextRequest) {
  const refuse = () =>
    NextResponse.json({ error: "Not available to listeners" }, { status: 403 });
  const method = req.method.toUpperCase();

  // Checked decoded as well as raw. Next routes on the raw path today — a
  // tester's /api/%61dmin/import-jobs was measured answering 404, in dev and
  // from `next start` — but a gate that only holds because of how the router
  // happens to treat escapes is one router change from not holding.
  let pathname: string;
  try {
    pathname = decodeURIComponent(req.nextUrl.pathname);
  } catch {
    return refuse();
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return NextResponse.redirect(new URL("/", req.url));
  }
  if (pathname.startsWith("/api/admin/")) return refuse();
  // The editing tools' reads. Only the owner's trim and review screens call
  // these, and they are not cheap: sections transcribes the whole recording
  // with whisper (~440MB on a 1GB VM) and the other two decode all of it with
  // ffmpeg, so a loop of GETs from a tester could take the app down.
  if (/^\/api\/tracks\/[^/]+\/(sections|silences|peaks)$/.test(pathname)) return refuse();
  if (method === "GET" || method === "HEAD") return NextResponse.next();
  if (method !== "POST") return refuse();
  if (pathname === "/api/auth/logout") return NextResponse.next();
  if (pathname === "/api/plays" || pathname === "/api/streak/goal") return NextResponse.next();
  return refuse();
}

export const config = {
  // Everything except Next's own build output and static asset requests.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
