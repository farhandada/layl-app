"use client";

import { useSyncExternalStore } from "react";
import type { GapAyah } from "@/lib/gap-skip";

/**
 * Skip gaps: the switch, and the timeline the player skips by.
 *
 * Module state rather than context: the player's `timeupdate` handler is
 * where a skip has to happen — it keeps firing with the phone locked, which a
 * React render can't be counted on to — and it reads these directly, so the
 * player provider needed no new props, state or re-registered listeners.
 * The switch is per phone (localStorage), like the follow-along translation
 * toggle; the timeline is loaded by components/gap-skip-loader.tsx.
 */

const KEY = "layl:skip-gaps";
const listeners = new Set<() => void>();

let enabled: boolean | null = null;

function read(): boolean {
  if (enabled === null) {
    try {
      // On unless switched off: the owner's pick, Nov 2026. Stored as "0"
      // when off, so a phone that never touched it gets the default.
      enabled = window.localStorage.getItem(KEY) !== "0";
    } catch {
      enabled = false;
    }
  }
  return enabled;
}

export function skipGapsEnabled(): boolean {
  return typeof window !== "undefined" && read();
}

export function setSkipGaps(on: boolean) {
  enabled = on;
  try {
    if (on) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, "0");
  } catch {
    // Private browsing: on for this visit only.
  }
  for (const l of listeners) l();
}

export function useSkipGaps(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => false,
  );
}

export type GapTimeline = { trackId: string; ayat: GapAyah[]; surahAyat: number | null };

let timeline: GapTimeline | null = null;

export function setGapTimeline(next: GapTimeline | null) {
  timeline = next;
}

/** The timeline for `trackId`, or null — a stale one never applies. */
export function gapTimelineFor(trackId: string | null): GapTimeline | null {
  return timeline && trackId && timeline.trackId === trackId ? timeline : null;
}
