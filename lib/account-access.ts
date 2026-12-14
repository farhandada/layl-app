/**
 * Whether a tester's session still counts, asked by proxy.ts on every request.
 *
 * A signed cookie can't be taken back, so switching a tester off has to be a
 * database answer. Proxy runs on Node in Next 16, so it can ask — but asking
 * Neon on every request would put a round trip (and, after five idle minutes,
 * a cold start) in front of every screen. One process serves the app, so the
 * answer is kept here for a minute: switching someone off takes effect
 * everywhere within that, and Settings clears its own entry at once.
 *
 * It records nothing. Until Nov 24 2026 the same pass wrote when a tester was
 * last seen, for "Opened 4 min ago" on the Testers screen; the owner asked
 * not to see it, and the column went with it.
 */
import { sessionFrom, type Session } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const TTL_MS = 60_000;

type Entry = { active: boolean; checkedAt: number };

/**
 * On globalThis, not module scope. Next bundles proxy.ts apart from the route
 * handlers, so each gets its own copy of this module in the same process —
 * and the Testers route clearing *its* copy left the proxy's answer standing:
 * on the live site a tester switched off went on browsing for up to the full
 * minute. The process is one, so its global object is the one shared place.
 */
const shared = globalThis as typeof globalThis & {
  __laylTesterAccess?: { cache: Map<string, Entry> };
};
shared.__laylTesterAccess ??= { cache: new Map() };
const { cache } = shared.__laylTesterAccess;

export async function testerIsActive(accountId: string): Promise<boolean> {
  const now = Date.now();
  const hit = cache.get(accountId);
  if (hit && now - hit.checkedAt < TTL_MS) {
    return hit.active;
  }
  const row = await prisma.account
    .findUnique({ where: { id: accountId }, select: { role: true, disabledAt: true } })
    .catch(() => undefined);
  // A database that can't be reached keeps the last answer rather than
  // signing every tester out over a blip; with none, it lets them through,
  // since what a tester can reach is read-only and they were signed in.
  if (row === undefined) return hit?.active ?? true;
  const active = row !== null && row.role === "listener" && row.disabledAt === null;
  cache.set(accountId, { active, checkedAt: now });
  return active;
}

/**
 * The session a cookie stands for, or null for none: a tester switched off or
 * deleted still holds a cookie that verifies. For the pages the proxy lets
 * through signed out (app/c/[code]), which have to ask for themselves.
 */
export async function liveSession(token: string | undefined): Promise<Session | null> {
  const session = await sessionFrom(token);
  if (session?.role === "listener" && !(await testerIsActive(session.accountId))) return null;
  return session;
}

/** Called by the Testers routes, so a switch-off doesn't wait out the cache. */
export function forgetTester(accountId: string): void {
  cache.delete(accountId);
}

