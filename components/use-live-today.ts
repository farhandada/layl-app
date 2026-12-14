"use client";

import { useEffect, useState } from "react";
import { usePlayer } from "@/components/player-provider";
import { localDateKey } from "@/lib/local-date";
import { knownTodaySeconds, onTodaySeconds } from "@/lib/today-listening";

/** Once a second: the ring shows m:ss, and nothing coarser reads as live. */
const TICK_MS = 1000;

/**
 * Today's listening counted along as it plays: the largest total the server
 * has given (`base` from a page, or a report's answer, lib/today-listening.ts)
 * plus what has played since the last report. It was a figure read on load
 * and every 30s, so a streak line sat at "3 min to go" for half a minute and
 * a circle's board held whatever it opened with.
 *
 * Never past what the server will say: the unreported part is the same span
 * the next report carries, and the next answer takes its place.
 */
export function useLiveToday(base: number | null, phoneDay = true): number | null {
  const { isPlaying, unreportedSeconds } = usePlayer();
  const [, setTick] = useState(0);

  useEffect(() => onTodaySeconds(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => setTick((t) => t + 1), TICK_MS);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  if (base === null) return null;
  // `phoneDay` false: `base` is counted on another day than this phone's (a
  // circle's Central day seen from abroad), so the phone's own total for
  // its today is not a newer reading of it.
  return (phoneDay ? Math.max(base, knownTodaySeconds(localDateKey())) : base) + unreportedSeconds();
}
