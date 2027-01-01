"use client";

import { describeError, errorScreen } from "@/lib/page-error";
import type { UsageEvent } from "@/lib/usage-events";

/**
 * The phone's side of usage counts (lib/usage-events.ts): taps add to a
 * tally here and the tally goes to /api/usage as the app goes to the
 * background, by sendBeacon, so counting never costs a request while it is
 * in use. Nothing is sent with a count but its name and how many, and with a
 * page error its scrubbed text and kind of screen (lib/page-error.ts).
 */
const tally = new Map<UsageEvent, number>();
const broke = new Map<string, number>();
let pending = 0;

export function countUsage(event: UsageEvent): void {
  tally.set(event, (tally.get(event) ?? 0) + 1);
  if (++pending >= 40) sendUsage();
}

/** At most five a page load, so one error repeating in a loop reads as one problem. */
const MAX_ERRORS = 5;
let errors = 0;

/** Counts a page error, and keeps what it was if this phone has been told (below). */
export function countPageError(error: unknown): void {
  if (errors++ >= MAX_ERRORS) return;
  if (toldOfErrors()) {
    const key = `${errorScreen(window.location.pathname)}|${describeError(error)}`;
    broke.set(key, (broke.get(key) ?? 0) + 1);
  }
  countUsage("error:page");
}

/**
 * The privacy policy promises word in the app before a change to it takes
 * effect, so a phone keeps nothing of an error but the count until it has
 * shown that word (components/policy-note.tsx; the owner's pick, Dec 21 2026).
 */
const TOLD_KEY = "layl:policy-told";
/** Every change said so far, kept as a list: a phone told of one still has the next to hear. */
const TOLD = ["errors", "juz", "zone", "repeat"];

function told(): string[] {
  try {
    return (localStorage.getItem(TOLD_KEY) ?? "").split(" ");
  } catch {
    return [];
  }
}

export function toldOfErrors(): boolean {
  return told().includes("errors");
}

export function toldOfPolicy(): boolean {
  const heard = told();
  return TOLD.every((change) => heard.includes(change));
}

export function markToldOfPolicy(): void {
  try {
    localStorage.setItem(TOLD_KEY, TOLD.join(" "));
  } catch {
    // No storage: never told as far as this phone knows, so nothing is kept.
  }
}

export function sendUsage(): void {
  if (tally.size === 0) return;
  const lines = [...broke].map(([key, n]) => {
    const cut = key.indexOf("|");
    return { screen: key.slice(0, cut), text: key.slice(cut + 1), n };
  });
  const body = JSON.stringify({ ...Object.fromEntries(tally), ...(lines.length ? { broke: lines } : {}) });
  tally.clear();
  broke.clear();
  pending = 0;
  try {
    if (navigator.sendBeacon?.("/api/usage", new Blob([body], { type: "application/json" }))) return;
  } catch {}
  void fetch("/api/usage", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
}
