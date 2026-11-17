"use client";

import { useEffect, useState } from "react";
import { localDateKey } from "@/lib/local-date";
import { forgetCachedPages } from "@/lib/forget-pages";
import { useToast } from "@/components/toast-provider";
import { GOAL_MINUTES } from "@/lib/streak";
import { emitGoalChanged } from "@/lib/streak-event";
import { useDownloads } from "@/components/use-downloads";
import { formatBytes, removeAllDownloads } from "@/lib/downloads";

/**
 * The streak, which only the phone can work out: it is anchored on the
 * listener's own calendar date (see lib/listen-days.ts). Blank until it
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

/**
 * Settings → Daily goal: how many minutes keep the streak alive today. Per
 * sign-in, so a tester's goal is theirs. Raising it applies from today; days
 * already kept stay kept (each day stores the goal it was judged by).
 */
export function DailyGoalPicker({ className }: { className: string }) {
  const toast = useToast();
  const [goal, setGoal] = useState<number | null>(null);
  const [saving, setSaving] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { goalSeconds?: number } | null) => {
        if (data?.goalSeconds) setGoal(Math.round(data.goalSeconds / 60));
      })
      .catch(() => {});
  }, []);

  function pick(minutes: number) {
    if (saving !== null || minutes === goal) return;
    setSaving(minutes);
    fetch("/api/streak/goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes, localDate: localDateKey() }),
    })
      .then((res) => {
        if (!res.ok) throw new Error();
        setGoal(minutes);
        emitGoalChanged();
        toast(`Daily goal: ${minutes} minutes`);
      })
      .catch(() => toast("Couldn't change the goal. Try again."))
      .finally(() => setSaving(null));
  }

  return (
    <div className={className}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm">Daily goal</span>
        <span className="block text-xs text-muted">Listening that keeps your streak going each day</span>
        <span role="radiogroup" aria-label="Daily goal in minutes" className="mt-2.5 flex gap-2">
          {GOAL_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={goal === m}
              onClick={() => pick(m)}
              className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 ${
                goal === m ? "bg-accent text-black" : "bg-surface-2 text-text"
              } ${saving === m ? "opacity-60" : ""}`}
            >
              {m} min
            </button>
          ))}
        </span>
      </span>
    </div>
  );
}


/**
 * Settings → This phone → Downloads: how much is saved for offline, and the
 * one place to clear it. Nothing downloads on its own (lib/downloads.ts), so
 * this is the whole of the storage story.
 */
export function DownloadsRow({ className }: { className: string }) {
  const toast = useToast();
  const { saved, bytes } = useDownloads();
  const [confirm, setConfirm] = useState(false);
  const count = saved.size;
  return (
    <div className={className}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm">Downloads</span>
        <span className="block text-xs text-muted">
          {count === 0
            ? "Nothing saved. Use ⋮ → Download on a recitation to listen offline."
            : `${count} ${count === 1 ? "recitation" : "recitations"} · ${formatBytes(bytes)} on this phone`}
        </span>
      </span>
      {count > 0 && (
        <button
          type="button"
          onClick={() => {
            if (!confirm) {
              setConfirm(true);
              return;
            }
            void removeAllDownloads().then(() => {
              setConfirm(false);
              toast("Downloads removed");
            });
          }}
          className={`min-h-12 shrink-0 rounded-full px-4 text-sm font-semibold ${
            confirm ? "bg-red-500/15 text-red-400" : "text-muted"
          }`}
        >
          {confirm ? "Remove all?" : "Remove all"}
        </button>
      )}
    </div>
  );
}
