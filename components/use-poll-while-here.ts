"use client";

import { useEffect, useRef } from "react";
import { usePlayer } from "@/components/player-provider";

/** Left alone this long with nothing playing, an open screen stops asking. */
const IDLE_AFTER_MS = 3 * 60_000;

/**
 * Calls `load` every `everyMs` while the screen is on show, and at once on
 * coming back to the app. Stops asking once the phone has been left on the
 * screen untouched for three minutes with nothing playing: every ask wakes
 * the database, and Neon's free hours running out takes the site down
 * (lib/db-activity.ts). While something plays the reports keep it awake
 * anyway, so then the asks cost nothing extra. A touch or a return starts
 * them again.
 */
export function usePollWhileHere(load: () => void, everyMs: number): void {
  const { isPlaying } = usePlayer();
  const playingRef = useRef(isPlaying);
  const loadRef = useRef(load);
  useEffect(() => {
    playingRef.current = isPlaying;
    loadRef.current = load;
  });

  useEffect(() => {
    let touchedAt = Date.now();
    const touch = () => {
      touchedAt = Date.now();
    };
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (!playingRef.current && Date.now() - touchedAt > IDLE_AFTER_MS) return;
      loadRef.current();
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      touch();
      loadRef.current();
    };
    const timer = window.setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pointerdown", touch, { passive: true });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pointerdown", touch);
    };
  }, [everyMs]);
}
