"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { SLEEP_OPTIONS } from "@/components/sleep-timer";
import TrackArt from "@/components/track-art";

/**
 * The Timer's sheet: stop after a recitation in the queue, each with the
 * clock time it ends, or in 15, 30 or 60 minutes. The owner's pick 2, "In
 * surahs", from mockups/sleep-timer/ (Nov 30-Dec 1 2026): a surah is the
 * natural place to stop, and what someone falling asleep wants to know is
 * when it ends, not a countdown.
 *
 * The minutes finish the section under way and stop in measured quiet
 * (lib/sleep-stop.ts); a recitation stops at its own end.
 */

/** How many of the queue are offered: what's playing and the two after it. */
const ROWS = 3;
const ROLE = ["Now playing", "Next", "Then"];

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function StopAfterSheet({ onClose }: { onClose: () => void }) {
  const {
    queue,
    index,
    currentTime,
    duration,
    sleepEndsAt,
    sleepAfterId,
    sleepMinutes,
    setSleepTimer,
    setSleepAfter,
  } = usePlayer();

  // The clock is read in a tick, not in render, which React requires to be
  // pure; the first tick is immediate.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const rows = queue.slice(index, index + ROWS);
  // When each ends: what's left of this one, then each after it whole.
  const first = Math.max(0, (duration || rows[0]?.durationSeconds || 0) - currentTime);
  const ends = rows.reduce<number[]>(
    (sums, t, i) => [...sums, i === 0 ? first : sums[i - 1] + (t.durationSeconds || 0)],
    [],
  );
  const on = sleepEndsAt !== null || sleepAfterId !== null;

  return (
    <BottomSheet usage="sheet:timer" title="Stop after" onClose={onClose}>
      {rows.map((t, i) => {
        const picked = sleepAfterId === t.id;
        return (
          <button
            key={`${t.id}-${i}`}
            type="button"
            onClick={() => {
              setSleepAfter(t.id);
              onClose();
            }}
            className="flex min-h-16 w-full items-center gap-3 px-5 py-2 text-left transition active:bg-surface-2"
          >
            <TrackArt track={t} small className="h-12 w-12 shrink-0 rounded-md" />
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-[15px] font-semibold ${picked ? "text-accent" : ""}`}>{t.title}</span>
              <span className="block text-[13px] text-muted">{ROLE[i]}</span>
            </span>
            <span className="text-sm text-muted tabular-nums">{now === null ? "" : clock(now + ends[i] * 1000)}</span>
            <span className="flex w-5 justify-end text-accent">{picked && <Check size={18} strokeWidth={2.6} />}</span>
          </button>
        );
      })}

      <p className="px-5 pt-3 text-[11px] font-semibold tracking-[0.12em] text-muted">OR IN</p>
      <div className="flex gap-2 px-5 pt-3 pb-2">
        {SLEEP_OPTIONS.map((minutes) => {
          const picked = sleepMinutes === minutes;
          return (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                setSleepTimer(minutes);
                onClose();
              }}
              className={`min-h-12 flex-1 rounded-full border text-sm transition active:scale-[0.97] ${
                picked ? "border-accent/50 bg-accent/10 font-semibold text-accent" : "border-border text-muted"
              }`}
            >
              {minutes === 60 ? "1 hour" : `${minutes} min`}
            </button>
          );
        })}
      </div>

      {on && (
        <>
          <div className="mx-5 mt-2 h-px bg-border" />
          <SheetRow
            label="Turn off"
            onClick={() => {
              setSleepTimer(null);
              onClose();
            }}
          />
        </>
      )}
    </BottomSheet>
  );
}
