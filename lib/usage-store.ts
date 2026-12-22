import "server-only";
import { forgetSeason } from "@/lib/circle-juz";
import { prisma } from "@/lib/prisma";
import { lastQueryAt, quietly } from "@/lib/db-activity";
import { errorScreen, scrubError, type ErrorLine } from "@/lib/page-error";
import { USAGE_EVENTS, isUsageEvent, usageDay, type UsageEvent } from "@/lib/usage-events";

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
type Broke = { day: string; screen: string; build: string; text: string; count: number };
type State = { pending: Map<string, number>; broke: Map<string, Broke>; lastFlush: number; flushing: Promise<void> | null };
const g = globalThis as unknown as { __laylUsage?: State };
const state: State = (g.__laylUsage ??= { pending: new Map(), broke: new Map(), lastFlush: Date.now(), flushing: null });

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

/** The policy that says errors are kept takes effect this day (components/privacy-policy.tsx). */
const ERRORS_FROM = "2026-12-22";
/** Different errors held between writes, and taken from one phone's batch. */
const MAX_BROKE = 60;
const MAX_LINES = 5;
export const ERROR_DAYS = 30;

/** Adds what broke, scrubbed again here: what a phone sends is never kept as it came. */
export function addErrors(lines: unknown, at = new Date()): number {
  const day = usageDay(at);
  if (!Array.isArray(lines) || day < ERRORS_FROM) return 0;
  const build = (process.env.NEXT_PUBLIC_BUILD_ID ?? "dev").slice(0, 12);
  let added = 0;
  for (const line of lines.slice(0, MAX_LINES) as Partial<ErrorLine>[]) {
    if (typeof line?.text !== "string" || typeof line.screen !== "string") continue;
    const text = scrubError(line.text);
    const n = Math.min(MAX_LINES, Math.floor(Number(line.n)));
    if (!text || !(n > 0)) continue;
    const screen = Object.hasOwn(USAGE_EVENTS, `screen:${line.screen}`) ? line.screen : errorScreen("/other/");
    const key = JSON.stringify([day, screen, build, text]);
    const held = state.broke.get(key);
    if (held) held.count += n;
    else if (state.broke.size < MAX_BROKE) state.broke.set(key, { day, screen, build, text, count: n });
    else continue;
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
  if ((state.pending.size === 0 && state.broke.size === 0) || state.flushing) return;
  if (now - state.lastFlush < FLUSH_EVERY_MS) return;
  if (now - lastQueryAt() > AWAKE_WITHIN_MS) return;
  void flushUsage();
}

/** Writes everything pending now. A failed write puts the counts back. */
export async function flushUsage(): Promise<void> {
  if (state.flushing) return state.flushing;
  if (state.pending.size === 0 && state.broke.size === 0) return;
  const batch = state.pending;
  const broke = state.broke;
  state.pending = new Map();
  state.broke = new Map();
  state.lastFlush = Date.now();
  state.flushing = quietly(async () => {
    try {
      await prisma.$transaction([
        ...[...batch].map(([key, n]) => {
          const [day, event] = key.split("|");
          return prisma.usageCount.upsert({
            where: { day_event: { day, event } },
            create: { day, event, count: n },
            update: { count: { increment: n } },
          });
        }),
        ...[...broke.values()].map(({ count, ...id }) =>
          prisma.pageError.upsert({
            where: { day_screen_build_text: id },
            create: { ...id, count },
            update: { count: { increment: count } },
          }),
        ),
        prisma.pageError.deleteMany({ where: { day: { lt: usageDay(new Date(Date.now() - ERROR_DAYS * 86_400_000)) } } }),
      ]);
      // What was part heard of a juz, once Ramadan is over (the policy says
      // so). Its own failure only: the counts above are already written, and
      // the catch below would count them twice.
      await forgetSeason().catch((err) => console.error("[juz] tidying failed", err));
    } catch (err) {
      for (const [key, n] of batch) state.pending.set(key, (state.pending.get(key) ?? 0) + n);
      for (const [key, b] of broke) {
        const held = state.broke.get(key);
        if (held) held.count += b.count;
        else state.broke.set(key, b);
      }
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

/** What broke over the last `days` days, most often first, written and pending. */
export async function readErrors(days: number, now = new Date()): Promise<ErrorLine[]> {
  const from = usageDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const rows = await prisma.pageError.findMany({ where: { day: { gte: from } } });
  const lines = new Map<string, ErrorLine>();
  for (const { screen, text, count } of [...rows, ...[...state.broke.values()].filter((b) => b.day >= from)]) {
    const key = `${screen}|${text}`;
    const line = lines.get(key);
    if (line) line.n += count;
    else lines.set(key, { screen, text, n: count });
  }
  return [...lines.values()].sort((a, b) => b.n - a.n);
}
