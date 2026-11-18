/**
 * Runs once when the server starts. Today it only starts the daily reminder
 * sender (lib/push.ts): every five minutes, in this process, because this is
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
  if (!process.env.VAPID_PRIVATE_KEY) return;
  if (process.env.NODE_ENV !== "production" && !process.env.PUSH_IN_DEV) return;

  // Once per process, however often the module is evaluated.
  const flag = globalThis as unknown as { __laylReminders?: boolean };
  if (flag.__laylReminders) return;
  flag.__laylReminders = true;

  const { sendDueReminders } = await import("@/lib/push");
  const tick = () => {
    sendDueReminders().catch((err) => console.error("push: reminder pass failed", err));
  };
  setTimeout(tick, 30_000);
  setInterval(tick, 5 * 60_000);
}
