"use client";

import { useSyncExternalStore } from "react";

/**
 * Discover's Auto scroll (the owner, Dec 11 2026: "some people like to just
 * leave it & explore all the different recitations"; their pick 1 of three
 * mock-ups, the words "Auto scroll" and a switch beside For you / Following).
 * Off, a passage goes round until a swipe, as it always has. On, a passage
 * heard to its end turns the page to the next.
 *
 * Kept on this phone only (localStorage), like the swipe that ends the peek:
 * a way of listening, not anything about what was listened to.
 *
 * Outside React because the switch sits on the tab row and the clock that
 * reads it in each tab's own feed, and the clock reads it every frame.
 */
const KEY = "layl:discover-auto-scroll";

let on: boolean | null = null;
const listeners = new Set<() => void>();

export function autoScrollOn(): boolean {
  if (on === null) {
    try {
      on = localStorage.getItem(KEY) === "1";
    } catch {
      on = false;
    }
  }
  return on;
}

export function setAutoScroll(next: boolean): void {
  on = next;
  try {
    localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    /* kept for this visit only */
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Off on the server: a phone with it saved on draws it on once hydrated. */
export function useAutoScroll(): boolean {
  return useSyncExternalStore(subscribe, autoScrollOn, () => false);
}

/**
 * What a passage heard to its end does: round again, or on to the next.
 * Only on with a next passage in hand, and never under a finger or while a
 * turn is still settling, where a page turned by itself would fight the hand.
 */
export function atPassageEnd(o: { auto: boolean; at: number; count: number; busy: boolean }): "again" | "next" {
  return o.auto && !o.busy && o.at + 1 < o.count ? "next" : "again";
}
