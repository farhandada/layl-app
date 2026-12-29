"use client";

import { useEffect } from "react";
import { TIME_ZONE_COOKIE } from "@/lib/time-zone";

/**
 * Tells the server which time zone the phone is in, for "this month".
 *
 * Listening is keyed by the phone's own date (lib/local-date.ts), but the
 * monthly figures — the account's "Top reciters this month", a reciter's "min this
 * month" — were cut on the server's clock, which runs in UTC. On the last
 * evening of a month in the US that was already next month, and every
 * figure emptied for hours; east of UTC the new month opened on the old one.
 * Written on every open and every return to the app rather than once, so
 * travelling updates it. Returns were missed until Dec 29 2026: iOS keeps the
 * app loaded for days, so a phone that flew went on being reminded at 8 PM
 * of the zone it left until the page happened to load again.
 *
 * A phone with notifications keeps its zone on its subscription too, "so 9
 * PM is the phone's 9 PM" (lib/push.ts), and that was written only when a
 * switch in Notifications was touched: a phone flown from Texas to India
 * would go on being reminded at 9 PM Central, 8:30 in the morning there
 * (the owner's ask, Dec 13 2026, with a tester abroad; read off the code,
 * no one's row was looked at). So a zone this phone hasn't sent yet is sent, once,
 * as `zoneOnly`: the route moves the zone of this account's own
 * subscription and touches nothing else.
 */
const SENT_ZONE_KEY = "layl-push-zone";

async function tellReminders(zone: string) {
  if (localStorage.getItem(SENT_ZONE_KEY) === zone) return;
  // Not `ready`: no worker registers in development, and it would wait forever.
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  if (sub) {
    const res = await fetch("/api/push/subscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), timeZone: zone, zoneOnly: true }),
    });
    if (!res.ok) return;
  }
  // No subscription: turning one on sends the zone itself (daily-reminder.tsx).
  localStorage.setItem(SENT_ZONE_KEY, zone);
}

export default function TimeZoneCookie() {
  useEffect(() => {
    const tell = () => {
      if (document.visibilityState !== "visible") return;
      try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (!zone) return;
        document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
        void tellReminders(zone).catch(() => {});
      } catch {
        // No Intl zone: the server's clock stands, as before.
      }
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, []);
  return null;
}
