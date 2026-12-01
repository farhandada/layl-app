"use client";

import { useEffect, useState } from "react";
import { formatTime } from "@/lib/types";

/**
 * The minutes the Timer offers (components/stop-after-sheet.tsx), under the
 * queue's recitations: three, as the owner's pick drew them (Dec 1 2026).
 */
export const SLEEP_OPTIONS = [15, 30, 60] as const;

/** Ticks down once a second so the remaining time stays honest. */
export function SleepLabel({
  endsAt,
  afterTitle,
}: {
  endsAt: number | null;
  /** The recitation it stops after, when one was picked. */
  afterTitle: string | null;
}) {
  // The clock is read in the tick, not in render, which React requires to be
  // pure; the first tick is immediate so a timer just set doesn't show a
  // stale figure for a second.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (endsAt === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [endsAt]);

  // "Timer" at rest, the owner's word (Dec 1 2026; "Sleep timer" and
  // "Stop after" turned down, the moon alone too). Once set, what it will do.
  if (afterTitle !== null) return <span>After {afterTitle}</span>;
  if (endsAt === null || now === null) return <span>Timer</span>;
  const remaining = Math.max(0, Math.round((endsAt - now) / 1000));
  // Time is up and the section under way is being finished (lib/sleep-stop.ts).
  if (remaining === 0) return <span>Last section</span>;
  return <span>{formatTime(remaining)}</span>;
}
