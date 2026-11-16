"use client";

import { useCallback, useEffect, useState } from "react";
import { Flame } from "lucide-react";
import { localDateKey } from "@/lib/local-date";
import { onStreakEarned } from "@/lib/streak-event";

// Deliberately just the streak, not a running weekly total: this is fetched
// once per page load and refreshed only when a streak is earned. The streak
// tolerates that — it changes at most once a day, right when the refresh
// happens — but a minutes-this-week figure would drift stale the moment you
// sit and actually listen for a while.
type Stats = { streakDays: number };


/**
 * Fetched client-side rather than passed down from the server page: the
 * streak is anchored on the listener's own calendar date, which the server
 * doesn't know until the browser says so.
 *
 * Its line is always laid out, so Home doesn't shift when it arrives, but the
 * number is shown only once it has been fetched. It used to start at zero and
 * stay there when the fetch failed — offline in the Simulator, Home said
 * "0-day streak" on a day with a streak of one. An unknown figure is left
 * blank rather than shown as a wrong one.
 */
export default function ListeningStats() {
  const [stats, setStats] = useState<Stats | null>(null);

  const load = useCallback(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Stats | null) => data && setStats(data))
      .catch(() => {});
  }, []);

  useEffect(load, [load]);

  // These numbers were read when the page loaded, so without this the header
  // would still say "0-day streak" while the toast announces one.
  useEffect(() => onStreakEarned(load), [load]);

  return (
    <p
      className={`flex items-center gap-1.5 text-sm text-muted transition-opacity ${
        stats ? "opacity-100" : "invisible opacity-0"
      }`}
      aria-hidden={stats ? undefined : true}
    >
      <Flame size={14} className={stats && stats.streakDays > 0 ? "text-accent" : ""} />
      {stats ? `${stats.streakDays}-day streak` : "streak"}
    </p>
  );
}
