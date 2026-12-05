"use client";

import { useSyncExternalStore } from "react";

/**
 * The tab a finger has just chosen, before the router has got there.
 *
 * A tab is a navigation, and the address changes only when the next page
 * is in hand. Measured on the production build in Playwright's WebKit at
 * iPhone size, with 400ms added to each page request (a phone on mobile
 * data to the VM): 270-330ms from the tap to anything changing, Search →
 * Library and Discover → Library alike. In that time the old tab stayed
 * lit and, on Discover, the feed sat there sounding, so the tap read as
 * missed (the owner, Dec 5 2026: going between Search, Discover and
 * Library "not really the best… make it a little more seamless").
 *
 * The tab bar lights the chosen tab from this the moment it is tapped, and
 * the mini player starts opening as Discover is left (components/nav.tsx,
 * components/player-bar.tsx). It is forgotten when the address arrives,
 * and after a few seconds in case it never does (a navigation cancelled
 * under a playing recitation, lib/hold-reload.ts), so a tap the router
 * dropped can't leave the wrong tab lit.
 */
let chosen: string | null = null;
let forget: number | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** How long a tap's tab is held lit with the address not yet changed. */
const GIVE_UP_MS = 4000;

export function chooseTab(href: string): void {
  chosen = href;
  window.clearTimeout(forget);
  forget = window.setTimeout(arrived, GIVE_UP_MS);
  tell();
}

/** The address changed: whatever was chosen has arrived (or was overtaken). */
export function arrived(): void {
  if (chosen === null) return;
  chosen = null;
  window.clearTimeout(forget);
  tell();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useChosenTab(): string | null {
  return useSyncExternalStore(subscribe, () => chosen, () => null);
}
