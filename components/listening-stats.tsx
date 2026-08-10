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

const EMPTY: Stats = { streakDays: 0 };

/**
 * Fetched client-side rather than passed down from the server page: the
 * streak is anchored on the listener's own calendar date, which the server
 * doesn't know until the browser says so.
 *
 * Always rendered, starting from zero — unlike the recommendation sections
 * below it, this doesn't hide itself until there's history.
 */
export default function ListeningStats() {
  const [stats, setStats] = useState<Stats>(EMPTY);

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
    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
      <Flame size={14} className={stats.streakDays > 0 ? "text-accent" : ""} />
      {stats.streakDays}-day streak
    </p>
  );
}
