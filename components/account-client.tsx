"use client";

import { useEffect, useState } from "react";
import { localDateKey } from "@/lib/local-date";
import { forgetCachedPages } from "@/lib/forget-pages";
import { useToast } from "@/components/toast-provider";

/**
 * The streak, which only the phone can work out: it is anchored on the
 * listener's own calendar date (see getListeningStats). Blank until it
 * arrives rather than a 0 that may be wrong — the same rule as Home's line.
 */
export function StreakFigure() {
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { streakDays: number } | null) => data && setDays(data.streakDays))
      .catch(() => {});
  }, []);

  return <span className={days === null ? "invisible" : undefined}>{days ?? 0}</span>;
}

/**
 * Drops the screens this phone keeps for opening offline (public/sw.js), the
 * way Spotify's Storage settings clear its cache. Audio and the app itself are
 * left alone, so nothing has to be fetched again but the pages. The fix for a
 * phone showing a screen that looks stale, without signing out.
 */
export function ClearSavedPages({ className }: { className: string }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      disabled={pending}
      className={className}
      onClick={() => {
        setPending(true);
        forgetCachedPages().then(() => {
          setPending(false);
          toast("Saved pages cleared");
        });
      }}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm">Clear saved pages</span>
        <span className="block text-xs text-muted">
          Screens kept for opening offline. Recitations stay.
        </span>
      </span>
      <span className="text-xs text-muted">{pending ? "Clearing…" : ""}</span>
    </button>
  );
}
