"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on while `on`. First (the owner's pick, Nov 2026) only in
 * follow-along: reading along, the phone dimmed and locked mid-surah. Dec 1
 * 2026 a tester wrote "my phone keeps going to sleep on it": the full
 * player's card shows the ayah and its meaning too, so it is read there as
 * well, and the lock moved up to the player sheet (which holds follow-along).
 * Only while the player is open and playing; paused, closed to the mini
 * player, or on another screen, the phone sleeps as it always does. The Screen
 * Wake Lock API — iOS releases the lock whenever the app is hidden, so it is
 * asked for again on coming back. Where the API is missing, nothing happens.
 */
export function useScreenAwake(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
