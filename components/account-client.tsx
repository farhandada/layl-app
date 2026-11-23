"use client";

import { useEffect, useState } from "react";
import { localDateKey } from "@/lib/local-date";
import { forgetCachedPages } from "@/lib/forget-pages";
import { useToast } from "@/components/toast-provider";
import { GOAL_MINUTES } from "@/lib/streak";
import { emitGoalChanged, emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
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

  // The figure and its words appear together: with only the number held back,
  // the line read "· -day streak" until the fetch came in, and wrapped between
  // "2-day" and "streak".
  // At zero, words rather than "0-day streak" (seen on a tester's screen in
  // the Nov 22 walk): Home's card says "Start a streak" for the same state.
  return (
    <span className={`whitespace-nowrap ${days === null ? "invisible" : ""}`}>
      {days === 0 ? (
        "No streak yet"
      ) : (
        <>
          <b className="font-semibold text-text tabular-nums">{days ?? 0}</b>-day streak
        </>
      )}
    </span>
  );
}

/**
 * Drops the screens this phone keeps for opening offline (public/sw.js), the
 * way Spotify's Storage settings clear its cache. Audio and the app itself are
 * left alone, so nothing has to be fetched again but the pages. The fix for a
 * phone showing a screen that looks stale, without signing out.
 */
export function ClearSavedPages({ className, icon }: { className: string; icon?: React.ReactNode }) {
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
      {icon}
      <span className="min-w-0 flex-1 text-base">Clear saved pages</span>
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

  useEffect(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { goalSeconds?: number } | null) => {
        if (data?.goalSeconds) setGoal(Math.round(data.goalSeconds / 60));
      })
      .catch(() => {});
  }, []);

  // Selected on the tap, saved behind it: the pill used to wait for the
  // server before lighting, which on the VM read as a button that hadn't
  // taken the press (Nov 2026). A failed save puts the old one back.
  function pick(minutes: number) {
    if (minutes === goal) return;
    const previous = goal;
    setGoal(minutes);
    fetch("/api/streak/goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes, localDate: localDateKey() }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { startsTomorrow?: boolean; streakEarned?: StreakEarned };
        emitGoalChanged();
        // The lit pill already says what the goal is; only the one thing it
        // can't show is worth a toast — that today, already met, keeps its own.
        if (data.startsTomorrow) toast(`${minutes} min from tomorrow`);
        if (data.streakEarned) emitStreakEarned(data.streakEarned);
      })
      .catch(() => {
        setGoal(previous);
        toast("Couldn't change the goal. Try again.");
      });
  }

  return (
    <div className={className}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm">Daily goal</span>
        <span role="radiogroup" aria-label="Daily goal in minutes" className="mt-2.5 flex gap-2">
          {GOAL_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={goal === m}
              onClick={() => pick(m)}
              className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition-[transform,background-color,color] duration-150 active:scale-95 ${
                goal === m ? "bg-accent text-black" : "bg-surface-2 text-text"
              }`}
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
export function DownloadsRow({ className, icon }: { className: string; icon?: React.ReactNode }) {
  const toast = useToast();
  const { saved, bytes } = useDownloads();
  const [confirm, setConfirm] = useState(false);
  const count = saved.size;
  return (
    <div className={className}>
      {icon}
      <span className="flex-1 text-base">Downloads</span>
      {/* The value on the right, like every other row here. */}
      <span className="text-base text-muted">
        {count === 0 ? "None" : `${count} · ${formatBytes(bytes)}`}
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
