"use client";

import { useCallback, useEffect, useState } from "react";
import { useLiveToday } from "@/components/use-live-today";
import { localDateKey } from "@/lib/local-date";
import { onGoalChanged, onStreakEarned } from "@/lib/streak-event";
import { knownTodaySeconds, noteTodaySeconds } from "@/lib/today-listening";
import type { StreakView } from "@/lib/streak";

/**
 * The signed-in account's streak, kept current: on load, when the app comes
 * back to the screen and when the goal is met. Today's minutes count along
 * by the second while a recitation plays (useLiveToday, from each listening
 * report's own answer); they were a stats read every 30s, and the line sat
 * at "3 min to go" for half a minute (the owner, Dec 12 2026: "more live").
 *
 * "Done" is only ever the server's: counted along, today stops a second
 * short of the goal until a report says it was met, so the line, the ring's
 * tick and the celebration all turn together.
 *
 * Starts from `initial` when the server already worked it out (Home does,
 * so the line paints with the page), else null until the first answer
 * arrives. An unknown streak is drawn blank, never as zero: "0 days" on a
 * day with a streak of one was seen offline.
 */
export function useStreak(initial: StreakView | null = null): [StreakView | null, () => void, (view: StreakView) => void] {
  const [view, setView] = useState<StreakView | null>(initial);

  const load = useCallback(() => {
    const date = localDateKey();
    fetch(`/api/plays/stats?date=${date}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StreakView | null) => {
        if (!data || !Array.isArray(data.week)) return;
        noteTodaySeconds(date, data.todaySeconds);
        setView(data);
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

  const live = useLiveToday(view?.todaySeconds ?? null);
  if (!view || live === null || live === view.todaySeconds) return [view, load, setView];
  const onServer = Math.max(view.todaySeconds, knownTodaySeconds(localDateKey()));
  const todaySeconds = onServer >= view.goalSeconds ? live : Math.min(live, view.goalSeconds - 1);
  return [{ ...view, todaySeconds }, load, setView];
}
