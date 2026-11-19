"use client";

import { useCallback, useEffect, useState } from "react";
import { usePlayer } from "@/components/player-provider";
import { localDateKey } from "@/lib/local-date";
import { onGoalChanged, onStreakEarned } from "@/lib/streak-event";
import type { StreakView } from "@/lib/streak";

/** How often today's ring is refreshed while something is playing. */
const LIVE_REFRESH_MS = 30_000;

/**
 * The signed-in account's streak, kept current: on load, when the app comes
 * back to the screen, when the goal is met, and every half minute while a
 * recitation plays — the ring is today's minutes, and a figure read once on
 * load would sit still while it fills.
 *
 * Starts from `initial` when the server already worked it out (Home does,
 * so the line paints with the page), else null until the first answer
 * arrives. An unknown streak is drawn blank, never as zero: "0 days" on a
 * day with a streak of one was seen offline.
 */
export function useStreak(initial: StreakView | null = null): [StreakView | null, () => void] {
  const { isPlaying } = usePlayer();
  const [view, setView] = useState<StreakView | null>(initial);

  const load = useCallback(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StreakView | null) => {
        if (data && Array.isArray(data.week)) setView(data);
      })
      .catch(() => {});
  }, []);

  useEffect(load, [load]);
  useEffect(() => onStreakEarned(load), [load]);
  useEffect(() => onGoalChanged(load), [load]);
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(load, LIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [isPlaying, load]);

  return [view, load];
}
