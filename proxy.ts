import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  createSessionToken,
  sessionFrom,
  type Session,
} from "@/lib/auth";
import { testerIsActive } from "@/lib/account-access";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";

/**
 * Gates the whole app, and is the one place that decides what a tester may
 * do. This is Next 16's `proxy` convention — the former `middleware.ts` — and
 * in Next 16 it runs on Node, which is what lets it ask the database whether
 * a tester has been switched off (lib/account-access.ts, cached for a minute).
 * It used to be written for the Edge runtime, which could not.
 */

// Paths reachable without a session. The PWA files must stay public or iOS
// cannot install the app from the home screen.
const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/manifest.webmanifest",
  "/sw.js",
  // The worker's levelling code (lib/mp3-gain.ts), loaded by its importScripts.
  // Behind the gate, a worker installing before sign-in got the login page
  // instead, failed to install, and took offline downloads down with it.
  "/mp3-gain.js",
  "/favicon.ico",
  // The lock screen's artwork. iOS fetches it with no cookies, so behind the
  // gate it never loaded. Public here, and still not open: the route answers
  // only for an address signed by lib/artwork-url.ts, which only a signed-in
  // page is given.
  "/api/artwork",
  // When the import queue last changed, for the Mac's import agent, which has
  // no session; a time and nothing else (app/api/worker/queue).
  "/api/worker/queue",
  // The worker asking the site to tell a tester their recitation is up;
  // takes nothing, says nothing, once in 20s at most (app/api/worker/published).
  "/api/worker/published",
  // Which build the server runs, asked on every return to the app
  // (lib/build-check.ts). Behind the gate a tester's ask reads their account
  // row, waking Neon; the answer is the version Settings already shows.
  "/api/build",
  // The privacy policy: the App Store asks for a link anyone can open, and
  // it reads nothing of anyone's (app/privacy/page.tsx).
  "/privacy",
  // Support, the other address the App Store asks for (app/support/page.tsx).
  "/support",
  // "Is this yours?": a reciter or the channel that posted a recording asks
  // for the credit to change or for it to be taken down. They have no
  // invite, so the page and its one write are open; the page reads nothing,
  // the write refuses before any query (app/api/claim, lib/rights-requests.ts).
  "/claim",
  "/api/claim",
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
  // A tester's invite link signs them in, so it can't sit behind sign-in.
  if (pathname.startsWith("/join/")) return true;
  // A group invite's names, each signing its member in (app/g/[code]).
  if (pathname.startsWith("/g/")) return true;
  // A circle's invite link: anyone a friend sends it to may join
  // (app/c/[code]). The page and its button read the session themselves.
  if (pathname.startsWith("/c/")) return true;
  // A friend link, the same way (app/f/[code]).
  if (pathname.startsWith("/f/")) return true;
  // Owner/tester switch for building (app/api/dev/as). The route itself also
  // refuses outside development and from anywhere but this machine.
  if (process.env.NODE_ENV === "development" && pathname === "/api/dev/as") return true;
  // Launch screens, for the same reason as the icons: iOS reads them when the
  // app is added to the home screen, which can happen signed out.
  // Surah tiles, a recitation's artwork when it has no picture, for the
  // same reason as /api/artwork: iOS fetches lock-screen artwork without
  // the page's cookies (scripts/build-surah-art.ts).
  return (
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/splash/") ||
    pathname.startsWith("/surah-art/") ||
    // The Arabic font: the sign-in screen's stylesheet names it too.
    pathname.startsWith("/fonts/")
  );
}

/**
 * Keeps a signed-in phone signed in while it's used. The cookie lasted
 * SESSION_MAX_AGE from sign-in and was never renewed, so a month after
 * signing in, cached screens still opened and audio still played from R2,
 * but every play report was refused: the streak, listening time and resume
 * position silently stopped. Past halfway, any request reissues it.
 */
async function renew(res: NextResponse, token: string, session: Session): Promise<NextResponse> {
  const expiry = Number(token.split(".")[0]);
  // A `stale` cookie (the owner's from before it was bound to the password,
  // lib/auth.ts) is swapped on its first request, whatever its age.
  if (!session.stale && (!Number.isFinite(expiry) || expiry - Date.now() > (SESSION_MAX_AGE * 1000) / 2)) return res;
  res.cookies.set(SESSION_COOKIE, await createSessionToken(session.role, session.accountId), {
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
  const session = await sessionFrom(token);
  if (session?.role === "admin") return renew(NextResponse.next(), token!, session);
  if (session?.role === "listener") {
    if (await testerIsActive(session.accountId)) {
      return renew(listenerGate(req), token!, session);
    }
    // Switched off or deleted: the cookie still verifies, so it is cleared
    // here rather than refused on every request until it expires.
    const out = signedOut(req, pathname, search);
    out.cookies.delete(SESSION_COOKIE);
    return out;
  }
  return signedOut(req, pathname, search);
}

function signedOut(req: NextRequest, pathname: string, search: string) {
  // API callers get a status they can branch on; page loads get redirected.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", req.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(loginUrl);
}

/**
 * Writes a tester may make: their own listening, goal, hearts and playlists,
 * and signing out. Each of those routes files what it writes under the
 * caller's account (lib/account.ts), so this list is "what is personal", not
 * "what a tester may touch of the owner's". Anything else that writes is
 * refused — a route added later is refused for testers until it is put here,
 * which `pnpm test:accounts` checks against every route in app/api.
 */
export const TESTER_WRITES: readonly RegExp[] = [
  /^\/api\/auth\/logout$/,
  /^\/api\/plays$/,
  /^\/api\/streak\/goal$/,
  // Taking on the double that wins their own lost streak back (lib/streak.ts).
  /^\/api\/streak\/restore$/,
  // Their own picture: an emblem or an Arabic letter, and a colour.
  /^\/api\/account\/avatar$/,
  // The zone their own streak's day ends in (lib/day-zone.ts).
  /^\/api\/account\/time-zone$/,
  // Removing themself and everything kept under their account (Privacy).
  /^\/api\/account\/delete$/,
  // The daily reminder for their own streak (lib/push.ts).
  /^\/api\/push\/subscription$/,
  /^\/api\/favorites$/,
  // Following a reciter, which only fills their own Library.
  /^\/api\/follows$/,
  // What Discover's feed noticed them hear or skip; shapes their own feed.
  /^\/api\/clips$/,
  // A note to the owner, read under Settings → Testers.
  /^\/api\/feedback$/,
  // Opening Your feedback: marks their own notes' changes seen (lib/my-feedback.ts).
  /^\/api\/feedback\/seen$/,
  // A link sent from their Add tab for the owner to import; it files a row
  // under their account and runs nothing (lib/link-requests.ts).
  /^\/api\/link-requests(\/file)?$/,
  /^\/api\/playlists$/,
  /^\/api\/playlists\/[^/]+$/,
  /^\/api\/playlists\/[^/]+\/tracks$/,
  // Circles they make, join, rename and leave; each only ever touches their
  // own membership, or a circle they're a member of (lib/circles.ts).
  /^\/api\/circles$/,
  /^\/api\/circles\/join$/,
  /^\/api\/circles\/[^/]+$/,
  /^\/api\/circles\/[^/]+\/leave$/,
  /^\/api\/circles\/[^/]+\/remove$/,
  // Taking, finishing and giving back a juz in a circle of theirs, and what
  // they have heard of one they took (lib/circle-juz.ts).
  /^\/api\/circles\/[^/]+\/juz$/,
  /^\/api\/juz\/heard$/,
  // Friends by link, their own link's code, and their own "Show my profile"
  // switch; each only ever touches the caller's own rows (lib/friends.ts).
  /^\/api\/friends$/,
  /^\/api\/friends\/link$/,
  /^\/api\/friends\/profile$/,
  // Taps counted for everyone at once, with no account kept (lib/usage-store.ts).
  /^\/api\/usage$/,
];

/**
 * What a tester may do: read, play, and keep their own lists.
 *
 * Enforced here rather than by hiding buttons, because a hidden button is not
 * a permission — the request can be made without the page. Every write is
 * refused except the personal ones in TESTER_WRITES. Pages under /admin
 * redirect home rather than showing an error a tester can do nothing about.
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
  if (TESTER_WRITES.some((r) => r.test(pathname))) return NextResponse.next();
  return refuse();
}

export const config = {
  // Everything except Next's own build output and static asset requests.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
