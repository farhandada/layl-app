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
 * Written on every open rather than once, so travelling updates it.
 */
export default function TimeZoneCookie() {
  useEffect(() => {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!zone) return;
      document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // No Intl zone: the server's clock stands, as before.
    }
  }, []);
  return null;
}
