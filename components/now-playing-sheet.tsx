"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  BookOpenText,
  ChevronDown,
  ListMusic,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from "lucide-react";
import FollowAlong, { useAyahTimeline } from "@/components/follow-along";
import { useSwipeToClose } from "@/components/use-swipe-to-close";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import BottomSheet from "@/components/bottom-sheet";
import SurahArabic from "@/components/surah-arabic";
import TrackMenu from "@/components/track-menu";
import { useCanEdit } from "@/components/role-provider";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import { scrollBehavior } from "@/lib/motion";

const SLEEP_OPTIONS = [5, 10, 15, 30, 45, 60] as const;

export default function NowPlayingSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const canEdit = useCanEdit();
  const {
    queue,
    index,
    current,
    isPlaying,
    currentTime,
    duration,
    repeat,
    shuffle,
    sleepEndsAt,
    sleepAfterTrack,
    toggle,
    next,
    prev,
    seek,
    playAt,
    cycleRepeat,
    toggleShuffle,
    setSleepTimer,
    setSleepAfterTrack,
  } = usePlayer();

  const [panel, setPanel] = useState<"none" | "sleep">("none");
  const [queueOpen, setQueueOpen] = useState(false);
  // The *track* the follow-along view was opened for, not a boolean. Playback
  // moves on to the next recitation on its own, and that one may have no
  // timeline at all; keyed this way the view closes itself when the track
  // changes, with no effect mirroring the track into state — which is what
  // `react-hooks/set-state-in-effect` is pointing at, and it's set in the
  // click handler where a flag like this belongs.
  const [followAlongFor, setFollowAlongFor] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  // Asked for whenever the sheet is open, because the answer is what decides
  // whether the button below exists — most of the library has never been
  // aligned, and offering follow-along on a track with no timeline would be a
  // button that goes nowhere.
  const timeline = useAyahTimeline(open && current ? current.id : null);
  const showFollowAlong = !!current && followAlongFor === current.id && !!timeline;

  // The controls that open a panel sit near the bottom of the sheet, so on a
  // phone the panel itself lands below the fold — it has to be brought up, or
  // opening it looks like nothing happened.
  //
  // Keyed on `panel` rather than done in a ref callback: this sheet re-renders
  // every second while a track plays, and an inline callback ref re-fires on
  // each of those, yanking the view back while you're trying to scroll it.
  useEffect(() => {
    if (panel === "none") return;
    panelRef.current?.scrollIntoView({
      behavior: scrollBehavior(),
      block: "nearest",
    });
  }, [panel]);

  // Lock background scroll while the sheet covers the screen.
  useEffect(() => {
    if (!open) return;
    // And let go of a field left focused underneath: opened from Search, the
    // search box kept focus behind the sheet, so its autocorrect bubble
    // floated over the artwork and the keyboard could come back over it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // The follow-along view sits above this sheet and has its own Escape
      // handler, so this one stands down while it's open rather than closing
      // the sheet out from under it.
      if (showFollowAlong) return;
      if (e.key === "Escape") (panel === "none" ? onClose : () => setPanel("none"))();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, panel, showFollowAlong]);

  // Pull the sheet down to put it away. Off while follow-along covers it —
  // that view takes the gesture itself — and it has to be declared up here,
  // above the early return, like any hook.
  const { ref: sheetRef, dismiss } = useSwipeToClose({
    enabled: open && !!current && !showFollowAlong,
    onClose,
    scroller: scrollerRef,
    handle: headerRef,
  });

  if (!open || !current) return null;

  const max = duration > 0 ? duration : current.durationSeconds || 0;

  // Rendered into <body> rather than where it sits in the tree. The player bar
  // this sheet opens from lives inside the fixed bottom stack, and that wrapper
  // carries a backdrop-blur — which makes it the containing block for every
  // fixed descendant, not just the transformed ones. So `inset-0` below stopped
  // meaning the viewport and started meaning the bar's own strip: tapping the
  // bar opened the sheet as a two-line sliver down at the bottom edge, header
  // and a slice of artwork, with the rest of it scrolled off the screen. The
  // portal lifts it out of that containing block so it covers the display
  // again. Everything the sheet opens in turn — the follow-along view, the
  // track menu's dialogs — rides along and is fixed by the same move.
  return createPortal(
    <div
      ref={sheetRef}
      className="sheet-rise fixed inset-0 z-50 flex flex-col bg-bg pt-safe pb-safe"
    >
      <header ref={headerRef} className="flex items-center justify-between px-4 py-3">
        <button
          onClick={dismiss}
          aria-label="Close now playing"
          className="rounded-full p-2 text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        <p className="text-xs font-medium tracking-wide text-muted uppercase">
          Now playing
        </p>
        {/* A listener has no menu, so an empty box of the same width keeps
            "Now playing" centred rather than sliding to the right edge
            (seen in the Simulator). */}
        {canEdit ? <TrackMenu track={current} /> : <span aria-hidden className="-mr-1.5 h-9 w-9 shrink-0" />}
      </header>

      <div
        ref={scrollerRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6"
      >
        {/* ---- artwork ---- */}
        <div className="mx-auto w-full max-w-sm shrink-0">
          {current.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={current.coverUrl}
              alt=""
              className="aspect-square w-full rounded-2xl object-cover shadow-2xl"
            />
          ) : (
            <ReciterAvatar
              name={current.reciterName}
              src={current.reciterPhotoUrl}
              className="aspect-square w-full rounded-2xl shadow-2xl"
            />
          )}
        </div>

        {/* ---- title ---- */}
        <div className="mx-auto mt-6 w-full max-w-sm">
          <h2 className="flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
            <span className="truncate">{trackDisplayTitle(current)}</span>
            <SurahArabic number={current.surahNumber} className="text-2xl font-normal text-muted" />
          </h2>
          {/* The way back to where a track lives, as Spotify's artist name
              is: their page, scrolled to this recitation and lit by the
              :target ring. Closes the sheet so the page is what you see. */}
          <Link
            href={`/reciter/${current.reciterId}#track-${current.id}`}
            onClick={onClose}
            className="mt-1 inline-flex min-h-8 max-w-full items-center truncate text-muted transition hover:text-text hover:underline"
          >
            {current.reciterName}
          </Link>
        </div>

        {/* ---- scrubber ---- */}
        <div className="mx-auto mt-6 w-full max-w-sm">
          <input
            type="range"
            min={0}
            max={max || 1}
            step={1}
            value={Math.min(currentTime, max)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek"
            className="h-1 w-full"
            style={{ "--range-progress": `${max > 0 ? (Math.min(currentTime, max) / max) * 100 : 0}%` } as React.CSSProperties}
          />
          <div className="mt-1.5 flex justify-between font-mono text-[11px] text-muted">
            <span>{formatTime(currentTime)}</span>
            <span>-{formatTime(Math.max(0, max - currentTime))}</span>
          </div>
        </div>

        {/* ---- transport ---- */}
        <div className="mx-auto mt-5 flex w-full max-w-sm items-center justify-center gap-8">
          <button
            onClick={prev}
            aria-label="Previous"
            className="rounded-full p-2 text-muted transition hover:text-text"
          >
            <SkipBack size={26} fill="currentColor" />
          </button>

          <button
            onClick={toggle}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-text text-bg transition hover:scale-105"
          >
            {isPlaying ? (
              <Pause size={26} fill="currentColor" />
            ) : (
              <Play size={26} fill="currentColor" className="ml-1" />
            )}
          </button>

          <button
            onClick={next}
            disabled={index + 1 >= queue.length && repeat !== "all"}
            aria-label="Next"
            className="rounded-full p-2 text-muted transition hover:text-text disabled:opacity-30"
          >
            <SkipForward size={26} fill="currentColor" />
          </button>
        </div>

        {/* ---- shuffle / repeat / sleep / queue ---- */}
        {/* Equal columns rather than spaced-around content: the sleep label
            changes width as it counts down ("Sleep timer" → "4:58"), and with
            justify-around every press of it slid its neighbours sideways
            under the thumb. */}
        <div className="mx-auto mt-6 grid w-full max-w-sm grid-cols-4 items-center justify-items-center gap-1">
          <ControlButton
            active={shuffle}
            onClick={toggleShuffle}
            label={shuffle ? "Shuffle on" : "Shuffle off"}
          >
            <Shuffle size={20} />
            <span>Shuffle</span>
          </ControlButton>

          <ControlButton
            active={repeat !== "off"}
            onClick={cycleRepeat}
            label={
              repeat === "one"
                ? "Repeat one"
                : repeat === "all"
                  ? "Repeat all"
                  : "Repeat off"
            }
          >
            {repeat === "one" ? <Repeat1 size={20} /> : <Repeat size={20} />}
            <span>
              {repeat === "one" ? "One" : repeat === "all" ? "All" : "Repeat"}
            </span>
          </ControlButton>

          <ControlButton
            active={sleepEndsAt !== null || sleepAfterTrack}
            onClick={() => setPanel(panel === "sleep" ? "none" : "sleep")}
            label="Sleep timer"
          >
            <Moon size={20} />
            <SleepLabel endsAt={sleepEndsAt} afterTrack={sleepAfterTrack} />
          </ControlButton>

          {/* The queue behind a button, the way Spotify has it, rather than
              listed under the controls (until Nov 2026), where it made the
              player a long scroll and the user didn't want it. */}
          <ControlButton active={false} onClick={() => setQueueOpen(true)} label="Queue">
            <ListMusic size={20} />
            <span>Queue</span>
          </ControlButton>
        </div>

        {panel === "sleep" && (
          <Panel title="Stop playing after" ref={panelRef}>
            {SLEEP_OPTIONS.map((minutes) => (
              <PanelOption
                key={minutes}
                selected={false}
                onClick={() => {
                  setSleepTimer(minutes);
                  setPanel("none");
                }}
              >
                {minutes} minutes
              </PanelOption>
            ))}
            <PanelOption
              selected={sleepAfterTrack}
              onClick={() => {
                setSleepAfterTrack(true);
                setPanel("none");
              }}
            >
              End of this recitation
            </PanelOption>
            {(sleepEndsAt !== null || sleepAfterTrack) && (
              <PanelOption
                selected={false}
                onClick={() => {
                  setSleepTimer(null);
                  setSleepAfterTrack(false);
                  setPanel("none");
                }}
              >
                Turn off
              </PanelOption>
            )}
          </Panel>
        )}

        {timeline && (
          <button
            onClick={() => setFollowAlongFor(current.id)}
            className="mx-auto mt-4 flex w-full max-w-sm shrink-0 items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-left transition hover:bg-surface-2"
          >
            <BookOpenText size={18} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Follow along</span>
              <span className="block truncate text-xs text-muted">
                {/* Lowest to highest rather than first to last: a reciter
                    who goes back over ayat ends the list on a repeat. */}
                {timeline.surahName ?? "Ayat"} {Math.min(...timeline.ayat.map((a) => a.ayah).filter((a) => a > 0))}–
                {Math.max(...timeline.ayat.map((a) => a.ayah))}
              </span>
            </span>
          </button>
        )}
      </div>

      {queueOpen && (
        <BottomSheet title="Queue" onClose={() => setQueueOpen(false)}>
          <QueueList
            queue={queue}
            index={index}
            isPlaying={isPlaying}
            onPick={(i) => {
              playAt(i);
              setQueueOpen(false);
            }}
          />
        </BottomSheet>
      )}

      {timeline && (
        <FollowAlong
          open={showFollowAlong}
          timeline={timeline}
          currentTime={currentTime}
          isPlaying={isPlaying}
          onToggle={toggle}
          // Tapping an ayah means "recite this one", so it starts a paused
          // recitation as well as moving it. It used to only seek, which on a
          // paused track looked like the tap had done nothing. Both calls sit
          // in the tap handler itself, which is what iOS wants of a play.
          onSeek={(seconds) => {
            seek(seconds);
            if (!isPlaying) toggle();
          }}
          onClose={() => setFollowAlongFor(null)}
        />
      )}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ pieces

/**
 * What's playing and what comes after it — not what already played, which is
 * what Spotify's queue shows too, and what Previous is for. It used to be the
 * whole queue under the controls, titled "Queue · 3 of 9".
 */
function QueueList({
  queue,
  index,
  isPlaying,
  onPick,
}: {
  queue: PlayerTrack[];
  index: number;
  isPlaying: boolean;
  onPick: (i: number) => void;
}) {
  const now = queue[index];
  const next = queue.slice(index + 1);
  return (
    <div className="px-3">
      {now && (
        <>
          <p className="px-2 pt-1 pb-1 text-xs font-medium text-muted">Now playing</p>
          <QueueRow track={now} current playing={isPlaying} onClick={() => onPick(index)} />
        </>
      )}
      <p className="px-2 pt-4 pb-1 text-xs font-medium text-muted">Next up</p>
      {next.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted">Nothing after this one.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {next.map((track, j) => (
            <li key={`${track.id}-${index + 1 + j}`}>
              <QueueRow track={track} onClick={() => onPick(index + 1 + j)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QueueRow({
  track,
  current = false,
  playing = false,
  onClick,
}: {
  track: PlayerTrack;
  current?: boolean;
  playing?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition ${
        current ? "bg-surface-2/60" : "active:bg-surface-2/40"
      }`}
      aria-label={current ? `${playing ? "Playing" : "Paused"}: ${trackDisplayTitle(track)}` : `Play ${trackDisplayTitle(track)}`}
    >
      <span className="min-w-0 flex-1">
        <span className={`flex items-baseline gap-2 text-sm ${current ? "font-medium text-accent" : ""}`}>
          <span className="truncate">{trackDisplayTitle(track)}</span>
          <SurahArabic number={track.surahNumber} className="text-base font-normal text-muted" />
        </span>
        <span className="block truncate text-xs text-muted">{track.reciterName}</span>
      </span>
      <span className="shrink-0 font-mono text-xs text-muted tabular-nums">
        {track.durationSeconds > 0 ? formatTime(track.durationSeconds) : "—"}
      </span>
    </button>
  );
}

function ControlButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`flex min-w-16 flex-col items-center gap-1 rounded-lg px-3 py-2 text-[11px] transition ${
        active ? "text-accent" : "text-muted hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  children,
  ref,
}: {
  title: string;
  children: React.ReactNode;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    // shrink-0 is load-bearing: this is a flex item in the sheet's column, and
    // `overflow-hidden` gives it an automatic minimum size of zero, so once the
    // sheet's content overflowed it shrank to 2px — its own borders — and
    // clipped every option. The panel was open the whole time and invisible.
    <div
      ref={ref}
      // scroll-mb-4 is for the scroll-into-view above: without it the panel
      // comes to rest flush against the bottom edge, which reads as cut off.
      className="mx-auto mt-3 w-full max-w-sm shrink-0 scroll-mb-4 overflow-hidden rounded-xl border border-border bg-surface"
    >
      <p className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase">
        {title}
      </p>
      <ul className="pb-1">{children}</ul>
    </div>
  );
}

function PanelOption({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <li>
      <button
        onClick={onClick}
        className={`w-full px-4 py-2.5 text-left text-sm transition hover:bg-surface-2 ${
          selected ? "text-accent" : ""
        }`}
      >
        {children}
      </button>
    </li>
  );
}

/** Ticks down once a second so the remaining time stays honest. */
function SleepLabel({
  endsAt,
  afterTrack,
}: {
  endsAt: number | null;
  afterTrack: boolean;
}) {
  const [, force] = useState(0);

  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  // Named for what it does, not what it is: "Sleep" under a moon reads as a
  // mode you're switching on, and "Track" doesn't say which end of one.
  if (afterTrack) return <span>End of track</span>;
  if (endsAt === null) return <span>Sleep timer</span>;

  const remaining = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
  return <span>{formatTime(remaining)}</span>;
}
