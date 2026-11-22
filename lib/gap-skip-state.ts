"use client";

import { useSyncExternalStore } from "react";
import type { ConfirmedBreak, GapAyah } from "@/lib/gap-skip";

/**
 * Skip breaks: the switch, and the timeline the player skips by.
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

/** What's playing, as the skip needs it: its ayat, and its confirmed breaks. */
export type GapTimeline = { trackId: string; ayat: GapAyah[]; breaks: ConfirmedBreak[] };

let timeline: GapTimeline | null = null;

export function setGapTimeline(next: GapTimeline | null) {
  timeline = next;
}

/** The timeline for `trackId`, or null — a stale one never applies. */
export function gapTimelineFor(trackId: string | null): GapTimeline | null {
  return timeline && trackId && timeline.trackId === trackId ? timeline : null;
}

/**
 * One break being listened to on purpose: tapped in the player's list of
 * breaks, to hear what Skip breaks leaves out. The skip stands down for that
 * stretch and that pass only — it ends itself the moment playback is
 * anywhere else, so nothing has to remember to switch it back.
 */
let hearing: { trackId: string; startSeconds: number; endSeconds: number } | null = null;

export function hearBreak(trackId: string, stretch: ConfirmedBreak) {
  hearing = { trackId, startSeconds: stretch.startSeconds, endSeconds: stretch.endSeconds };
}

/** Whether `time` in `trackId` is inside the break being heard. */
export function hearingBreak(trackId: string | null, time: number): boolean {
  if (!hearing) return false;
  // A second of grace before it: a seek lands where the file allows, which
  // can be a hair ahead of where it was sent.
  const inside =
    hearing.trackId === trackId &&
    time >= hearing.startSeconds - 1 &&
    time < hearing.endSeconds;
  if (!inside) hearing = null;
  return inside;
}

/**
 * Sent on `window` when the player jumps a break, with how long it was, so
 * the jump can be said on screen (components/gap-skip-loader.tsx). An event
 * and not a callback: the jump happens in the player's `timeupdate`, above
 * the toast provider in the tree.
 */
export const BREAK_SKIPPED_EVENT = "layl:break-skipped";
export type BreakSkipped = { seconds: number };
