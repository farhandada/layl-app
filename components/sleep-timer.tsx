"use client";

import { useEffect, useState } from "react";
import { formatTime } from "@/lib/types";

/**
 * The minutes the sleep timer offers, after "End of this recitation". Six
 * choices down to three, Nov 30 2026: a recitation is not a playlist of
 * three-minute songs, and 5 or 10 minutes is less than most surahs.
 */
export const SLEEP_OPTIONS = [15, 30, 60] as const;

/** Ticks down once a second so the remaining time stays honest. */
export function SleepLabel({
  endsAt,
  afterTrack,
}: {
  endsAt: number | null;
  afterTrack: boolean;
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

  // Named for what it does, not what it is: "Sleep" under a moon reads as a
  // mode you're switching on, and "Track" doesn't say which end of one.
  if (afterTrack) return <span>End of track</span>;
  if (endsAt === null) return <span>Sleep timer</span>;

  if (now === null) return <span>Sleep timer</span>;
  const remaining = Math.max(0, Math.round((endsAt - now) / 1000));
  // Time is up and the ayah under way is being finished (lib/sleep-stop.ts).
  if (remaining === 0) return <span>Last ayah</span>;
  return <span>{formatTime(remaining)}</span>;
}
