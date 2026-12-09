import "server-only";
import { prisma } from "@/lib/prisma";
import { lastQueryAt, quietly } from "@/lib/db-activity";
import { isUsageEvent, usageDay, type UsageEvent } from "@/lib/usage-events";

/**
 * Usage counts, held in this process and written to UsageCount now and
 * then (lib/usage-events.ts says what is counted and why nothing else is).
 *
 * Never on a timer of its own: anything that wakes the database on a clock
 * runs out Neon's free hours (CLAUDE.md, "Anything reading the DB on a
 * timer must let Neon sleep"). Counts are written only when the database is
 * already awake for someone else (a query in the last minute) and at most
 * every 30 minutes, inside `quietly` so the write itself keeps nothing
 * awake; and once more as the server stops (instrumentation.ts), so a
 * deploy doesn't lose them. A crash can lose up to the last 30 minutes.
 */
type State = { pending: Map<string, number>; lastFlush: number; flushing: Promise<void> | null };
const g = globalThis as unknown as { __laylUsage?: State };
const state: State = (g.__laylUsage ??= { pending: new Map(), lastFlush: Date.now(), flushing: null });

const FLUSH_EVERY_MS = 30 * 60_000;
const AWAKE_WITHIN_MS = 60_000;
/** One phone's batch can't add more than this to one event (a stuck loop, a script). */
const MAX_PER_BATCH = 50;

/** Adds counts. Names not on the list are dropped, never stored. */
export function addUsage(counts: Partial<Record<string, unknown>>, at = new Date()): number {
  const day = usageDay(at);
  let added = 0;
  for (const [name, raw] of Object.entries(counts)) {
    if (!isUsageEvent(name)) continue;
    const n = Math.min(MAX_PER_BATCH, Math.floor(Number(raw)));
    if (!(n > 0)) continue;
    const key = `${day}|${name}`;
    state.pending.set(key, (state.pending.get(key) ?? 0) + n);
    added += n;
  }
  return added;
}

/** One event, from server code (join, sign-in). */
export function countUsage(event: UsageEvent): void {
  addUsage({ [event]: 1 });
}

/** Writes what is pending if the database is awake anyway and it has been a while. */
export function flushUsageIfAwake(now = Date.now()): void {
  if (state.pending.size === 0 || state.flushing) return;
  if (now - state.lastFlush < FLUSH_EVERY_MS) return;
  if (now - lastQueryAt() > AWAKE_WITHIN_MS) return;
  void flushUsage();
}

/** Writes everything pending now. A failed write puts the counts back. */
export async function flushUsage(): Promise<void> {
  if (state.flushing) return state.flushing;
  if (state.pending.size === 0) return;
  const batch = state.pending;
  state.pending = new Map();
  state.lastFlush = Date.now();
  state.flushing = quietly(async () => {
    try {
      await prisma.$transaction(
        [...batch].map(([key, n]) => {
          const [day, event] = key.split("|");
          return prisma.usageCount.upsert({
            where: { day_event: { day, event } },
            create: { day, event, count: n },
            update: { count: { increment: n } },
          });
        }),
      );
    } catch (err) {
      for (const [key, n] of batch) state.pending.set(key, (state.pending.get(key) ?? 0) + n);
      console.error("[usage] write failed, kept for next time", err);
    }
  }).finally(() => {
    state.flushing = null;
  });
  return state.flushing;
}

/** Totals per event over the last `days` days (today included), written and pending. */
export async function readUsage(days: number, now = new Date()) {
  const dayList = Array.from({ length: days }, (_, i) => usageDay(new Date(now.getTime() - i * 86_400_000)));
  const rows = await prisma.usageCount.findMany({ where: { day: { in: dayList } } });
  const today = dayList[0];
  const totals = new Map<string, { week: number; today: number }>();
  const add = (day: string, event: string, n: number) => {
    const t = totals.get(event) ?? { week: 0, today: 0 };
    t.week += n;
    if (day === today) t.today += n;
    totals.set(event, t);
  };
  for (const r of rows) add(r.day, r.event, r.count);
  for (const [key, n] of state.pending) {
    const [day, event] = key.split("|");
    if (dayList.includes(day)) add(day, event, n);
  }
  return totals;
}
