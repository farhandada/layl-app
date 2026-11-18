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
 * The same pass records when a tester was last seen, at most every ten
 * minutes, which is all "last opened" on the Testers screen needs.
 */
import { prisma } from "@/lib/prisma";

const TTL_MS = 60_000;
const SEEN_EVERY_MS = 10 * 60_000;

type Entry = { active: boolean; checkedAt: number };
const cache = new Map<string, Entry>();
const lastTouched = new Map<string, number>();

export async function testerIsActive(accountId: string): Promise<boolean> {
  const now = Date.now();
  const hit = cache.get(accountId);
  if (hit && now - hit.checkedAt < TTL_MS) {
    if (hit.active) touch(accountId, now);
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
  if (active) touch(accountId, now);
  return active;
}

/** Called by the Testers routes, so a switch-off doesn't wait out the cache. */
export function forgetTester(accountId: string): void {
  cache.delete(accountId);
}

function touch(accountId: string, now: number) {
  if (now - (lastTouched.get(accountId) ?? 0) < SEEN_EVERY_MS) return;
  lastTouched.set(accountId, now);
  void prisma.account
    .update({ where: { id: accountId }, data: { lastSeenAt: new Date(now) } })
    .catch(() => {});
}
