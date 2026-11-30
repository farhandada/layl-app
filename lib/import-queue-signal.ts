/**
 * When the import queue last changed, held in this process, so the Mac's
 * import agent can ask the site whether there is anything to do without
 * asking the database (scripts/import-worker-agent.sh).
 *
 * The agent wakes every five minutes. Asking Neon each time kept the free
 * database awake for as long as the Mac was (lib/push-schedule.ts has the
 * arithmetic: it sleeps after five idle minutes, and 100 CU-hours a month
 * don't cover a database that never does). Every way a job is queued or
 * retried goes through `kickWorker` in this process, which calls
 * `noteQueueChanged`; a fresh process starts out "changed", since it can't
 * know what happened before it. What arrives some other way (a script
 * requeuing rows straight in the database) waits for the agent's six-hourly
 * drain, or for a drain run by hand.
 */
type State = { changedAt: number };
const g = globalThis as unknown as { __laylImportQueue?: State };
const state: State = (g.__laylImportQueue ??= { changedAt: Date.now() });

export function noteQueueChanged(): void {
  state.changedAt = Date.now();
}

export function queueChangedAt(): number {
  return state.changedAt;
}
