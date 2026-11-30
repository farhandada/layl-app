/**
 * When this process last asked the database something, not counting the
 * notification pass itself (lib/push-schedule.ts says why that matters: a
 * pass that counted its own queries would keep the database awake forever,
 * which is the bill this exists to stop).
 *
 * Kept on globalThis because Next can evaluate a module more than once in
 * one process, and every copy must read the same clock.
 */
type State = { lastQueryAt: number; quiet: number };
const g = globalThis as unknown as { __laylDbActivity?: State };
const state: State = (g.__laylDbActivity ??= { lastQueryAt: 0, quiet: 0 });

/** Called for every query the client runs (lib/prisma.ts). */
export function noteQuery(): void {
  if (state.quiet === 0) state.lastQueryAt = Date.now();
}

/** Milliseconds since the epoch of the last query anyone else made; 0 for none. */
export function lastQueryAt(): number {
  return state.lastQueryAt;
}

/**
 * Runs `fn` without its queries counting as activity. A request that
 * happens to query while it runs isn't counted either; the pass has just
 * woken the database, so what that request changed is picked up by the
 * next pass that something else's query brings.
 */
export async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  state.quiet++;
  try {
    return await fn();
  } finally {
    state.quiet--;
  }
}
