"use client";

import { useEffect, useState } from "react";
import { Moon } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { formatTime } from "@/lib/types";

/** The minutes the sleep timer offers, in the full player and on Home. */
export const SLEEP_OPTIONS = [5, 10, 15, 30, 45, 60] as const;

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
  return <span>{formatTime(remaining)}</span>;
}

/**
 * The sleep timer as a pill, for Home's "Before sleep" shelf: the timer is
 * the other thing you reach for at that hour, and in the full player it's two
 * taps away behind a recitation you may not have started yet. A sheet rather
 * than the player's inline panel, since this sits on a page.
 */
export function SleepTimerButton() {
  const { sleepEndsAt, sleepAfterTrack, setSleepTimer, setSleepAfterTrack } = usePlayer();
  const [open, setOpen] = useState(false);
  const on = sleepEndsAt !== null || sleepAfterTrack;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // 48px tall to the thumb, drawn smaller.
        className={`-my-3 flex min-h-12 shrink-0 items-center gap-1.5 px-1 text-sm ${on ? "text-accent" : "text-muted"}`}
      >
        <Moon size={16} />
        <SleepLabel endsAt={sleepEndsAt} afterTrack={sleepAfterTrack} />
      </button>
      {open && (
        <BottomSheet title="Stop playing after" onClose={() => setOpen(false)}>
          {SLEEP_OPTIONS.map((minutes) => (
            <SheetRow
              key={minutes}
              label={`${minutes} minutes`}
              onClick={() => {
                setSleepTimer(minutes);
                setOpen(false);
              }}
            />
          ))}
          <SheetRow
            label="End of this recitation"
            onClick={() => {
              setSleepAfterTrack(true);
              setOpen(false);
            }}
          />
          {on && (
            <SheetRow
              label="Turn off"
              onClick={() => {
                setSleepTimer(null);
                setSleepAfterTrack(false);
                setOpen(false);
              }}
            />
          )}
        </BottomSheet>
      )}
    </>
  );
}
