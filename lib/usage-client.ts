"use client";

import type { UsageEvent } from "@/lib/usage-events";

/**
 * The phone's side of usage counts (lib/usage-events.ts): taps add to a
 * tally here and the tally goes to /api/usage as the app goes to the
 * background, by sendBeacon, so counting never costs a request while it is
 * in use. Nothing is sent with a count but its name and how many.
 */
const tally = new Map<UsageEvent, number>();
let pending = 0;

export function countUsage(event: UsageEvent): void {
  tally.set(event, (tally.get(event) ?? 0) + 1);
  if (++pending >= 40) sendUsage();
}

export function sendUsage(): void {
  if (tally.size === 0) return;
  const body = JSON.stringify(Object.fromEntries(tally));
  tally.clear();
  pending = 0;
  try {
    if (navigator.sendBeacon?.("/api/usage", new Blob([body], { type: "application/json" }))) return;
  } catch {}
  void fetch("/api/usage", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
}
