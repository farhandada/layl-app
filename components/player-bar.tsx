"use client";

import { useState } from "react";
import { ChevronUp, Moon, Pause, Play, Repeat1, SkipBack, SkipForward, X } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import NowPlayingSheet from "@/components/now-playing-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import { formatTime, trackDisplayTitle } from "@/lib/types";

export default function PlayerBar() {
  const {
    current,
    isPlaying,
    currentTime,
    duration,
    repeat,
    sleepEndsAt,
    sleepAfterTrack,
    toggle,
    next,
    prev,
    seek,
    stop,
    queue,
    index,
  } = usePlayer();

  const [sheetOpen, setSheetOpen] = useState(false);

  if (!current) return null;

  const max = duration > 0 ? duration : current.durationSeconds || 0;
  const progress = max > 0 ? (currentTime / max) * 100 : 0;
  const sleeping = sleepEndsAt !== null || sleepAfterTrack;

  return (
    <>
      {/* No background of its own — the fixed wrapper in the app layout backs
          the whole stack, including the home-indicator strip below the nav. */}
      <div className="border-t border-border">
        {/* Thin progress line, always visible even where the slider is hidden. */}
        <div className="h-0.5 w-full bg-surface-2">
          <div
            className="h-full bg-accent transition-[width] duration-150 ease-linear"
            style={{ width: `${Math.min(progress, 100)}%` }}
          />
        </div>

        <div className="mx-auto flex max-w-5xl items-center gap-3 px-3 py-2.5">
          {/* Tapping anywhere on the track info opens the full player. */}
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Open now playing"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            {/* Track cover if it has one, otherwise the reciter's avatar. */}
            {current.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={current.coverUrl}
                alt=""
                className="h-11 w-11 shrink-0 rounded-md object-cover"
              />
            ) : (
              <ReciterAvatar
                name={current.reciterName}
                src={current.reciterPhotoUrl}
                className="h-11 w-11 shrink-0 rounded-md"
              />
            )}

            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium">
                  {trackDisplayTitle(current)}
                </span>
                {repeat === "one" && (
                  <Repeat1 size={12} className="shrink-0 text-accent" />
                )}
                {sleeping && <Moon size={12} className="shrink-0 text-accent" />}
              </span>
              <span className="block truncate text-xs text-muted">
                {current.reciterName}
              </span>
            </span>

            <ChevronUp size={16} className="shrink-0 text-muted" />
          </button>

          <div className="flex items-center gap-1">
            <button
              onClick={prev}
              aria-label="Previous"
              className="hidden rounded-full p-2 text-muted transition hover:text-text sm:block"
            >
              <SkipBack size={18} fill="currentColor" />
            </button>

            <button
              onClick={toggle}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-text text-bg transition hover:scale-105"
            >
              {isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" className="ml-0.5" />
              )}
            </button>

            <button
              onClick={next}
              disabled={index + 1 >= queue.length && repeat !== "all"}
              aria-label="Next"
              className="rounded-full p-2 text-muted transition hover:text-text disabled:opacity-30"
            >
              <SkipForward size={18} fill="currentColor" />
            </button>

            <button
              onClick={stop}
              aria-label="Close player"
              className="hidden rounded-full p-2 text-muted transition hover:text-text sm:block"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrub bar with timestamps — desktop and larger phones. */}
        <div className="mx-auto hidden max-w-5xl items-center gap-2 px-3 pb-2 sm:flex">
          <span className="w-10 text-right font-mono text-[11px] text-muted">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={max || 1}
            step={1}
            value={Math.min(currentTime, max)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek"
            className="h-1 flex-1"
            style={{ "--range-progress": `${Math.min(progress, 100)}%` } as React.CSSProperties}
          />
          <span className="w-10 font-mono text-[11px] text-muted">
            {formatTime(max)}
          </span>
        </div>
      </div>

      <NowPlayingSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </>
  );
}
