/**
 * A phone's notifications end with the sign-in they belonged to.
 *
 * The subscription is the phone's, not the person's, and signing out left it:
 * their streak and their circle's names went on arriving, in front of whoever
 * had the phone next, who couldn't switch them off since they weren't theirs
 * (Dec 22 2026, `pnpm test:signout`).
 *
 * Never `ready`, which waits for ever where no worker is registered, and never
 * longer than WAIT_MS: signing out must not hang on it.
 */
const WAIT_MS = 3000;

async function subscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker?.getRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
}

const bounded = (work: Promise<unknown>): Promise<void> =>
  Promise.race([work.catch(() => {}), new Promise((r) => setTimeout(r, WAIT_MS))]).then(() => {});

/** Before signing out, while the server still knows whose this phone is. */
export function stopNotifications(): Promise<void> {
  return bounded(
    (async () => {
      const sub = await subscription();
      if (!sub) return;
      // Both, each without the other: the row alone stops the sends, and the
      // phone alone refuses them (the push service answers 410 and
      // lib/push.ts drops the row).
      await Promise.allSettled([
        fetch("/api/push/subscription", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }),
        sub.unsubscribe(),
      ]);
    })(),
  );
}

/** After signing in: what the phone still takes for someone else goes; one's own stays. */
export function dropOthersNotifications(): Promise<void> {
  return bounded(
    (async () => {
      const sub = await subscription();
      if (!sub) return;
      const res = await fetch(`/api/push/subscription?endpoint=${encodeURIComponent(sub.endpoint)}`);
      if (!res.ok) return;
      const { subscribed } = (await res.json()) as { subscribed?: boolean };
      if (subscribed === false) await sub.unsubscribe();
    })(),
  );
}
