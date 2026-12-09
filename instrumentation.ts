/**
 * Runs once when the server starts. Today it only starts the daily reminder
 * sender (lib/push.ts): checked every minute, in this process, because this is
 * the one thing always running on the VM — the worker container is idle on
 * purpose, and a separate process for a few database reads a day would hold
 * memory the e2-micro doesn't have.
 *
 * Off unless the VAPID keys are set, and never in development unless
 * PUSH_IN_DEV says so, so a laptop running `pnpm dev` doesn't remind the
 * production phones.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Usage counts are held in memory and written now and then
  // (lib/usage-store.ts); a deploy stops this process with SIGTERM, so write
  // what is held first.
  const stopFlag = globalThis as unknown as { __laylUsageStop?: boolean };
  if (!stopFlag.__laylUsageStop) {
    stopFlag.__laylUsageStop = true;
    const { flushUsage } = await import("@/lib/usage-store");
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      process.once(signal, () => {
        void flushUsage().finally(() => process.exit(0));
      });
    }
  }
  if (!process.env.VAPID_PRIVATE_KEY) return;
  if (process.env.NODE_ENV !== "production" && !process.env.PUSH_IN_DEV) return;

  // Once per process, however often the module is evaluated.
  const flag = globalThis as unknown as { __laylReminders?: boolean };
  if (flag.__laylReminders) return;
  flag.__laylReminders = true;

  const { sendDueReminders, pushSchedule, markPushScheduleStale } = await import("@/lib/push");
  const { momentBetween } = await import("@/lib/push-schedule");
  const { lastQueryAt, quietly } = await import("@/lib/db-activity");

  // Every minute, and nearly always without the database: a pass that asked
  // it every five minutes kept Neon's free database awake around the clock,
  // ~180 CU-hours a month against the 100 it allows (lib/push-schedule.ts).
  // A pass runs when the database is awake for someone else anyway, at a
  // moment a notification can come due, and when there is no plan to go by
  // (the first pass, a phone's settings changed, or a pass failed). The last
  // two keep the old five-minute pace, so nothing is told later than before
  // except "new from" while the app is idle.
  const PASS_EVERY_MS = 5 * 60_000;
  let lastTick = Date.now();
  let lastPass = 0;
  let running = false;

  const tick = async () => {
    if (running) return;
    const now = Date.now();
    const from = lastTick;
    lastTick = now;
    const plan = pushSchedule();
    // Someone used the database since the last pass. Usually it is still
    // awake; a lone query four minutes back may cost one short wake, which
    // is what keeps anything it changed from waiting on the next moment.
    const awake = lastQueryAt() > lastPass;
    const paced = now - lastPass >= PASS_EVERY_MS;
    const due =
      (plan === null && paced) ||
      (plan !== null && momentBetween(plan, new Date(from), new Date(now))) ||
      (awake && paced);
    if (!due) return;
    running = true;
    lastPass = now;
    try {
      // Its own queries don't count as the database being in use, or every
      // pass would make the next one look free.
      await quietly(() => sendDueReminders(new Date(now)));
    } catch (err) {
      console.error("push: reminder pass failed", err);
      // Retried at the old five-minute pace, as a failure inside it is.
      markPushScheduleStale();
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 30_000);
  setInterval(tick, 60_000);
}
