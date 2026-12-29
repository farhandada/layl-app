import { zoneAt, type DayZone } from "@/lib/day-zone";

/**
 * The account's zone as this phone last heard it, so what it draws and
 * reports is the same day the server counts (lib/local-date.ts reads it).
 * The server's own reading always wins; this only keeps the two in step.
 */
const KEY = "layl:day-zone";
type Kept = { accountId: string; zone: DayZone };

let kept: Kept | null | undefined;
const listeners = new Set<() => void>();

export function onDayZone(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What the server is told: a phone opening, or a choice (app/api/account/time-zone). */
type Said = { phone: string; settled: string | null } | { choose: { keep: true } | { city: string } | { phone: string } };

export async function sendZone(said: Said): Promise<{ zone: DayZone; ask: boolean }> {
  const res = await fetch("/api/account/time-zone", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(said),
  });
  if (!res.ok) throw new Error();
  return res.json();
}

function read(): Kept | null {
  if (kept !== undefined) return kept;
  try {
    const raw = window.localStorage.getItem(KEY);
    kept = raw ? (JSON.parse(raw) as Kept) : null;
  } catch {
    kept = null;
  }
  return kept;
}

export function keepDayZone(accountId: string, zone: DayZone): void {
  kept = { accountId, zone };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Private browsing: held for as long as the page is.
  }
  for (const l of listeners) l();
}

/** Someone else signed in on this phone: their day isn't the last person's. */
export function forgetOtherDayZone(accountId: string): void {
  if (!read() || read()?.accountId === accountId) return;
  kept = null;
  try {
    window.localStorage.removeItem(KEY);
  } catch {}
}

export function keptDayZone(accountId: string): DayZone | null {
  const k = read();
  return k?.accountId === accountId ? k.zone : null;
}

/** The zone this phone counts days in, or null for its own clock. */
export function keptZone(now: Date = new Date()): string | null {
  if (typeof window === "undefined") return null;
  const k = read();
  return k ? zoneAt(k.zone, now) : null;
}
