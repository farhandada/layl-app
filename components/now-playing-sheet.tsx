"use client";

import TrackArt from "@/components/track-art";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpenText,
  ChevronDown,
  ChevronsRight,
  Heart,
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
import QueueSheet from "@/components/queue-sheet";
import SurahArabic from "@/components/surah-arabic";
import TrackMenu from "@/components/track-menu";
import { formatTime, trackDisplayTitle } from "@/lib/types";
import { activeAyahIndex } from "@/lib/ayah-timeline";
import { breakLength, type ConfirmedBreak } from "@/lib/gap-skip";
import { hearBreak, setSkipGaps, useSkipGaps } from "@/lib/gap-skip-state";
import Switch from "@/components/switch";
import { queueSource } from "@/lib/play-queue";
import { emitFavoriteChanged, onFavoriteChanged } from "@/lib/streak-event";
import { scrollBehavior } from "@/lib/motion";
import { SLEEP_OPTIONS, SleepLabel } from "@/components/sleep-timer";

export default function NowPlayingSheet({
  open,
  onClose,
  onLeave,
}: {
  open: boolean;
  onClose: () => void;
  /** Closed by a link inside it going elsewhere, not by being put away. */
  onLeave: () => void;
}) {
  const router = useRouter();
  const {
    queue,
    origin,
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
    cycleRepeat,
    toggleShuffle,
    setSleepTimer,
    setSleepAfterTrack,
  } = usePlayer();

  const skipGaps = useSkipGaps();
  const [panel, setPanel] = useState<"none" | "sleep" | "breaks">("none");
  const [queueOpen, setQueueOpen] = useState(false);
  // The heart's own answer for the track it was pressed on, ahead of the
  // server: the queue holds a copy of each track made when it was queued, so
  // its isFavorite can be stale, and a press should show at once.
  const [favorite, setFavorite] = useState<{ id: string; value: boolean } | null>(null);
  // A heart set in a list while the player is open shows here too.
  useEffect(
    () => onFavoriteChanged(({ trackId, favorite: value }) => setFavorite({ id: trackId, value })),
    [],
  );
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
  const timeline = useAyahTimeline(
    open && current ? current.id : null,
    current?.audioUrl ?? null,
  );
  const showFollowAlong = !!current && followAlongFor === current.id && !!timeline;

  // The breaks in this recording: the list the server confirmed and the
  // player jumps by (lib/gap-skip.ts) — so what is counted, listed and cut
  // out of the seek line here is exactly what will be skipped, nothing else.
  const breaks = useMemo<ConfirmedBreak[]>(() => timeline?.breaks ?? [], [timeline]);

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
  const breaksTotal = breaks.reduce((n, b) => n + b.endSeconds - b.startSeconds, 0);
  const breaksLabel = `${breaks.length} ${breaks.length === 1 ? "break" : "breaks"}`;
  const progress = max > 0 ? (Math.min(currentTime, max) / max) * 100 : 0;

  // Hear one break: play it from its start, once, with the skip standing
  // down for it. "Skips 4 breaks" is a claim about audio; this is the way to
  // check it by ear, which is the only check the owner trusts for a cut.
  function hear(stretch: ConfirmedBreak) {
    if (!current) return;
    hearBreak(current.id, stretch);
    seek(stretch.startSeconds);
    if (!isPlaying) toggle();
  }
  const source = queueSource(queue);

  const isFavorite =
    favorite?.id === current.id ? favorite.value : Boolean(current.isFavorite);
  function toggleFavorite() {
    if (!current) return;
    const id = current.id;
    const value = !isFavorite;
    setFavorite({ id, value });
    emitFavoriteChanged(id, value);
    fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId: id, favorite: value }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        router.refresh();
      })
      .catch(() => {
        // Everywhere the tap reached, not only this sheet: the lists and the
        // queue's copy stayed hearted after a failed tap offline.
        setFavorite({ id, value: !value });
        emitFavoriteChanged(id, !value);
      });
  }

  // The card's ayah: the one being recited, or — between ayat, where nothing
  // is lit — the one that comes next, shown unlit.
  const litIndex = timeline ? activeAyahIndex(timeline.ayat, currentTime) : -1;
  const cardLit = litIndex !== -1;
  const cardAyah = timeline
    ? cardLit
      ? timeline.ayat[litIndex]
      : (timeline.ayat.find((a) => a.startSeconds > currentTime) ?? null)
    : null;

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
          // 48px, pulled out by its margin so the chevron stays where it was (it was 38).
          className="-m-[5px] flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        {/* Where this is playing from, when the list is one reciter's — the
            place Spotify names its playlist or album. */}
        <p className="min-w-0 px-2 text-center leading-tight">
          <span className="block text-[10px] font-semibold tracking-[0.12em] text-muted uppercase">
            {origin ? "Playing from surah" : source ? "Playing from reciter" : "Now playing"}
          </span>
          {(origin || source) && (
            <span className="block truncate text-[13px] font-semibold">
              {origin ? origin.name : source!.reciterName}
            </span>
          )}
        </p>
        {/* Everyone has the menu now: Add to queue and Go to reciter are a
            listener's too (components/track-menu.tsx). */}
        <TrackMenu track={current} />
      </header>

      <div
        ref={scrollerRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6"
      >
        {/* ---- artwork ---- */}
        <div className="mx-auto w-full max-w-sm shrink-0">
          <TrackArt track={current} eager className="aspect-square w-full rounded-2xl shadow-2xl" />
        </div>

        {/* ---- title ---- */}
        <div className="mx-auto mt-6 flex w-full max-w-sm items-center gap-3">
          <div className="min-w-0 flex-1">
          <h2 className="flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
            <span className="truncate">{trackDisplayTitle(current)}</span>
            <SurahArabic number={current.surahNumber} className="text-2xl font-normal text-muted" />
          </h2>
          {/* The way back to where a track lives, as Spotify's artist name
              is: their page, scrolled to this recitation and lit by the
              :target ring. Closes the sheet so the page is what you see. */}
          <Link
            href={`/reciter/${current.reciterId}#track-${current.id}`}
            onClick={onLeave}
            // 48px tall to the thumb and 32 to the layout: the extra is
            // taken back in margin, so nothing around it moves.
            className="-mt-1 -mb-2 inline-flex min-h-12 max-w-full items-center truncate text-muted transition hover:text-text hover:underline"
          >
            {current.reciterName}
          </Link>
          </div>
          {/* Favourite what's playing without leaving the player. Each
              account's own hearts, testers included. */}
          <button
              onClick={toggleFavorite}
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              aria-pressed={isFavorite}
              className="-mr-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition active:scale-90"
            >
              <Heart
                size={24}
                className={isFavorite ? "text-accent" : "text-muted"}
                fill={isFavorite ? "currentColor" : "none"}
              />
            </button>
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
            // The line stays 4px (globals.css draws the track); the field
            // around it is 44px, taken back in margin, so there is something
            // to put a thumb on. The field was the line: 4px tall.
            className="-my-5 h-11 w-full"
            style={
              {
                "--range-progress": `${progress}%`,
                // With breaks being skipped, each is marked on the line in
                // the colour of the row that names them (lineWithBreaks).
                ...(skipGaps && breaks.length > 0 && max > 0
                  ? { "--range-track": lineWithBreaks(progress, breaks, max) }
                  : null),
              } as React.CSSProperties
            }
          />
          <div className="mt-1.5 flex justify-between text-xs text-muted tabular-nums">
            <span>{formatTime(currentTime)}</span>
            {/* "--:--" until the length is known: "-0:00" read as finished. */}
            <span>{max > 0 ? `-${formatTime(Math.max(0, max - currentTime))}` : "--:--"}</span>
          </div>
        </div>

        {/* ---- transport ---- */}
        {/* Shuffle and Repeat either side of play, where Spotify keeps them,
            rather than in a labelled row underneath with Sleep and Queue —
            they change what plays next, which is what this row is about. */}
        <div className="mx-auto mt-5 flex w-full max-w-sm items-center justify-between">
          <ModeButton
            active={shuffle}
            onClick={toggleShuffle}
            label={shuffle ? "Shuffle on" : "Shuffle off"}
          >
            <Shuffle size={22} />
          </ModeButton>

          <button
            onClick={prev}
            aria-label="Previous"
            className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-90"
          >
            <SkipBack size={28} fill="currentColor" />
          </button>

          <button
            onClick={toggle}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-text text-bg transition active:scale-95"
          >
            {isPlaying ? (
              <Pause size={26} fill="currentColor" />
            ) : (
              <Play size={26} fill="currentColor" className="ml-1" />
            )}
          </button>

          <button
            onClick={next}
            aria-label="Next"
            disabled={index + 1 >= queue.length && repeat !== "all"}
            className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-90 disabled:opacity-30"
          >
            <SkipForward size={28} fill="currentColor" />
          </button>

          <ModeButton
            active={repeat !== "off"}
            onClick={cycleRepeat}
            label={repeat === "one" ? "Repeat one" : repeat === "all" ? "Repeat all" : "Repeat off"}
          >
            {repeat === "one" ? <Repeat1 size={22} /> : <Repeat size={22} />}
          </ModeButton>
        </div>

        {/* Sleep timer at the left, the queue at the right — the queue is an
            icon of its own, bottom right, as Spotify places it. */}
        <div className="mx-auto mt-3 flex w-full max-w-sm items-center justify-between">
          <button
            onClick={() => setPanel(panel === "sleep" ? "none" : "sleep")}
            aria-label="Sleep timer"
            className={`-ml-2 flex min-h-12 items-center gap-2 rounded-full px-2 text-[13px] whitespace-nowrap transition ${
              sleepEndsAt !== null || sleepAfterTrack ? "text-accent" : "text-muted hover:text-text"
            }`}
          >
            <Moon size={20} />
            <SleepLabel endsAt={sleepEndsAt} afterTrack={sleepAfterTrack} />
          </button>
          {/* Skip breaks (lib/gap-skip.ts). Only on a recording that has
              breaks, and saying how many: it was a bare "Skip gaps" toggle on
              every recitation with a timeline, where on all but a handful
              there was nothing for it to do and so nothing a press could
              show. It opens the breaks, not just flips a switch. The switch
              itself also lives in Settings, where it can always be found. */}
          {breaks.length > 0 && (
            <button
              onClick={() => setPanel(panel === "breaks" ? "none" : "breaks")}
              aria-expanded={panel === "breaks"}
              className={`flex min-h-12 items-center gap-1.5 rounded-full px-2 text-[13px] whitespace-nowrap transition ${
                skipGaps ? "" : "text-muted hover:text-text"
              }`}
              // The marks' own colour, so the row says which stretches of
              // the line it means.
              style={skipGaps ? { color: SKIP_COLOUR } : undefined}
            >
              <ChevronsRight size={20} />
              {skipGaps ? `Skipping ${breaksLabel}` : breaksLabel}
            </button>
          )}
          <button
            onClick={() => setQueueOpen(true)}
            aria-label="Queue"
            className="-mr-2 flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
          >
            <ListMusic size={22} />
          </button>
        </div>

        {panel === "sleep" && (
          <Panel title="Stop playing after" ref={panelRef}>
            {/* First: the natural end of a recitation is the surah's. The
                minutes finish the ayah under way (lib/sleep-stop.ts). */}
            <PanelOption
              selected={sleepAfterTrack}
              onClick={() => {
                setSleepAfterTrack(true);
                setPanel("none");
              }}
            >
              End of this recitation
            </PanelOption>
            {SLEEP_OPTIONS.map((minutes) => (
              <PanelOption
                key={minutes}
                selected={false}
                onClick={() => {
                  setSleepTimer(minutes);
                  setPanel("none");
                }}
              >
                {minutes === 60 ? "1 hour" : `${minutes} minutes`}
              </PanelOption>
            ))}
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

        {panel === "breaks" && breaks.length > 0 && (
          <Panel title={`${breaksLabel} · ${breakLength(breaksTotal)}`} ref={panelRef}>
            <li className="flex min-h-14 items-center gap-3 pr-1 pl-4">
              <span className="min-w-0 flex-1">
                <span className="block text-sm">Skip breaks</span>
                <span className="block text-xs text-balance text-muted">
                  Al-Fatihah between rakahs, and long silences
                </span>
              </span>
              <Switch on={skipGaps} label="Skip breaks" onChange={setSkipGaps} />
            </li>
            {breaks.map((b) => (
              <li key={b.startSeconds}>
                <button
                  onClick={() => hear(b)}
                  aria-label={`Hear the break at ${formatTime(b.startSeconds)}`}
                  className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-sm transition hover:bg-surface-2"
                >
                  <Play size={14} fill="currentColor" className="shrink-0 text-muted" />
                  <span className="w-12 font-mono text-[13px]">{formatTime(b.startSeconds)}</span>
                  {/* What it is, because that is what was checked: every
                      sound in a break is Al-Fatihah, or there is none. */}
                  <span className="flex-1 truncate">
                    {b.holds === "fatihah" ? "Al-Fatihah" : "Silence"}
                    <span className="text-muted"> · {breakLength(b.endSeconds - b.startSeconds)}</span>
                  </span>
                  <span className="text-xs text-muted">Hear it</span>
                </button>
              </li>
            ))}
          </Panel>
        )}

        {/* ---- follow along ---- */}
        {/* A card under the controls with the ayah being recited, the way
            Spotify shows the line being sung, rather than a button naming a
            range. It lights an ayah only while that ayah is heard: through
            dhikr or a pause it shows the next one, unlit (MAX_HOLD_SECONDS). */}
        {timeline && (
          <button
            onClick={() => setFollowAlongFor(current.id)}
            className="mx-auto mt-6 w-full max-w-sm shrink-0 rounded-2xl border border-border bg-surface px-4 pt-3.5 pb-4 text-left transition active:scale-[0.99]"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <BookOpenText size={16} className="text-accent" />
              <span className="flex-1">Follow along</span>
              <span className="text-xs font-normal text-muted">
                {cardAyah
                  ? cardAyah.ayah === 0
                    ? "Basmala"
                    : `${timeline.surahName ?? "Ayah"} ${cardAyah.ayah}`
                  : ""}
              </span>
            </span>
            {cardAyah && (
              <span
                dir="rtl"
                lang="ar"
                className={`mt-2 line-clamp-2 text-right font-arabic text-[22px] leading-[1.9] transition-colors ${
                  cardLit ? "text-text" : "text-muted/70"
                }`}
              >
                {cardAyah.text}
              </span>
            )}
          </button>
        )}
      </div>

      {queueOpen && <QueueSheet onClose={() => setQueueOpen(false)} />}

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

/** Shuffle and Repeat: lit, with a dot under them, while on. */
function ModeButton({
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
      aria-pressed={active}
      className={`relative flex h-12 w-12 items-center justify-center rounded-full transition active:scale-90 ${
        active ? "text-accent" : "text-muted hover:text-text"
      }`}
    >
      {children}
      {active && <span aria-hidden className="absolute bottom-1 h-1 w-1 rounded-full bg-accent" />}
    </button>
  );
}


/**
 * The seek line as a gradient with the breaks marked on it: played in
 * accent, the rest in the surface colour, and each break in `SKIP_COLOUR`,
 * the colour the player's "Skipping…" row is written in. Each break was a
 * transparent gap until Nov 22 2026, and on a 4px line a gap reads as
 * nothing at all; the owner asked for marks on the line showing what is
 * cut out.
 *
 * Part of the track's own background rather than marks laid over the field,
 * so the thumb still rides on top of it. A break is drawn at least 0.8% of
 * the line wide: 55 seconds of a two-hour recording is under 3px, and a cut
 * that can't be seen explains nothing.
 */
/** What Skip breaks marks: the breaks on the line and the row that names them. */
const SKIP_COLOUR = "#f5c66a";

function lineWithBreaks(progress: number, breaks: ConfirmedBreak[], max: number): string {
  const cuts = breaks.map((b) => {
    const from = (b.startSeconds / max) * 100;
    const to = Math.max((b.endSeconds / max) * 100, from + 0.8);
    return [Math.max(0, from), Math.min(100, to)] as const;
  });
  const edges = [...new Set([0, progress, 100, ...cuts.flat()])].sort((x, y) => x - y);
  const stops: string[] = [];
  for (let i = 1; i < edges.length; i++) {
    const [from, to] = [edges[i - 1], edges[i]];
    const mid = (from + to) / 2;
    const colour = cuts.some(([a, b]) => mid >= a && mid < b)
      ? SKIP_COLOUR
      : mid < progress
        ? "var(--color-accent)"
        : "var(--color-surface-2)";
    stops.push(`${colour} ${from.toFixed(3)}% ${to.toFixed(3)}%`);
  }
  return `linear-gradient(to right, ${stops.join(", ")})`;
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

