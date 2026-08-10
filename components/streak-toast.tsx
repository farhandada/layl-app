"use client";

import { useEffect } from "react";
import { useToast } from "@/components/toast-provider";
import { onStreakEarned } from "@/lib/streak-event";

/**
 * Announces the day's streak the moment it's earned.
 *
 * Renders nothing — it exists only to sit *inside* ToastProvider, since the
 * player that hears the event from the server wraps it and so can't call
 * useToast() itself. See lib/streak-event.ts.
 */
export default function StreakToast() {
  const toast = useToast();

  useEffect(
    () =>
      onStreakEarned(({ streakDays }) => {
        toast(
          streakDays === 1
            ? "Streak started — 1 day"
            : `${streakDays}-day streak!`,
          "celebrate",
        );
      }),
    [toast],
  );

  return null;
}
