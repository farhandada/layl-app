"use client";

import IconSwap from "@/components/icon-swap";
import WaitRing from "@/components/wait-ring";
import TrackArt from "@/components/track-art";
import { lazy, Suspense, useEffect, useState } from "react";
import { ChevronUp, Moon, Pause, Play, Repeat1, SkipBack, SkipForward } from "lucide-react";
import { usePathname } from "next/navigation";
import { usePlayer } from "@/components/player-provider";
import { useChosenTab } from "@/lib/tab-intent";
import { formatTime, trackDisplayTitle } from "@/lib/types";

/**
 * The full-screen player, split out of the startup bundle.
 *
 * This bar lives in the app layout, so a plain import here reached every page
 * — and the sheet pulls in the follow-along view and the whole ⋮ menu behind
 * it, none of which a cold open has any use for. The bar itself renders
 * nothing until something is playing (see the early return below), so on most
 * cold opens the sheet was being downloaded and evaluated to draw no UI at
 * all.
 *
 * Fetched, instead, at the moment a track becomes current — which is the
 * moment this bar first appears and therefore the earliest a tap could ask for
 * the sheet. That is a chunk request with a whole recitation's worth of time
 * behind it, rather than one competing with hydration.
 */
const NowPlayingSheet = lazy(() => import("@/components/now-playing-sheet"));

/**
 * Asks this bar to open the full player. An event, because the sheet's
 * open state lives here and the asker (Discover) is a page away in the tree;
 * and here, because this is the one place the sheet is drawn.
 *
 * Discover's "Continue full surah" first only started the recitation, which
 * showed as this bar appearing under the feed — the owner: "it just opens up
 * that bar at the bottom… I'd prefer for it to actually open" (Nov 2026).
 */
export const OPEN_PLAYER_EVENT = "layl:open-player";

/**
 * Says the full player was put away: pulled down, the chevron, Escape. Not
 * sent when it closes because a link inside it went somewhere else.
 *
 * For Discover. There the full player is a detour from the feed ("Continue
 * full surah"), and putting it away left the surah playing under a feed
 * that sat silent, with this bar wedged between them — the owner: "I feel
 * like it should stop playing if I were to swipe down" (Nov 2026). The feed
 * listens and takes the sound back.
 */
export const PLAYER_CLOSED_EVENT = "layl:player-closed";

export default function PlayerBar() {
  const {
    current,
    isPlaying,
    buffering,
    currentTime,
    duration,
    repeat,
    sleepEndsAt,
    sleepAfterId,
    toggle,
    next,
    prev,
    seek,
    queue,
    index,
  } = usePlayer();

  const [sheetOpen, setSheetOpen] = useState(false);
  const pathname = usePathname();
  const chosenTab = useChosenTab();
  // Arriving, the fold starts once the feed has been drawn, two frames on.
  // Started in the frame the feed mounts, it lost its opening to that
  // frame's work: the bar stood at 71px, then 17px 62ms later, most of the
  // 260ms fold gone in one step (production build, WebKit, Dec 5 2026).
  const onDiscover = pathname === "/discover";
  const [folded, setFolded] = useState(onDiscover);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setFolded(onDiscover));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [onDiscover]);

  // Above the early return, because hooks have to be. Keyed on whether there
  // is a track rather than on which one: the import resolves once and every
  // later call is a no-op against the module cache.
  const playing = !!current;
  useEffect(() => {
    if (!playing) return;
    void import("@/components/now-playing-sheet");
  }, [playing]);

  // The full player can be asked for from elsewhere: Discover's "Continue
  // full surah" opens it over the feed (OPEN_PLAYER_EVENT says why).
  useEffect(() => {
    const open = () => setSheetOpen(true);
    window.addEventListener(OPEN_PLAYER_EVENT, open);
    return () => window.removeEventListener(OPEN_PLAYER_EVENT, open);
  }, []);

  if (!current) return null;
  // Discover is full screen, as a reel is (the owner's ask, Nov 2026), and
  // this bar is never shown there. It used to come back while the player
  // was sounding ("Continue full surah"), as the only way to reach what was
  // playing. But the full player opens by itself there, and putting it away
  // stops the surah and gives the sound back to the feed
  // (PLAYER_CLOSED_EVENT), so all the bar did was sit under the sheet and
  // show as the sheet slid away, until the surah's pause had landed: "that
  // thing at the bottom is still there for just a little bit" (the owner,
  // Nov 20).
  //
  // Folded shut, not unmounted. It was simply not drawn on Discover, so
  // arriving from Home with a recitation in the bar, the bar was there in one
  // frame and gone the next, 71px of it, as the feed cut in above (measured
  // frame by frame in WebKit, Dec 4 2026; the owner: "the thing at the
  // bottom, it doesn't transfer properly"). Now it closes downward on the
  // sheets' curve while the feed, already drawn behind it down to the tabs,
  // is uncovered, and opens the same way on leaving.
  //
  // Leaving, it opens from the tap, not from the next page arriving: it
  // waited on the address, so the feed sat 270-330ms after the tap with
  // nothing moving, then the page cut in and the bar rose over it after
  // (production build, page requests held 400ms, Dec 5 2026). Now it rises
  // over the feed while the page is fetched, and the page comes in under
  // it (lib/tab-intent.ts).
  const leaving = chosenTab !== null && chosenTab !== "/discover";
  const barHidden = onDiscover && folded && !leaving;

  const max = duration > 0 ? duration : current.durationSeconds || 0;
  const progress = max > 0 ? (currentTime / max) * 100 : 0;
  const sleeping = sleepEndsAt !== null || sleepAfterId !== null;

  return (
    <>
      {/* No background of its own — the fixed wrapper in the app layout backs
          the whole stack, including the home-indicator strip below the nav. */}
      <div
        data-player-bar
        inert={barHidden}
        className="grid transition-[grid-template-rows] duration-[260ms] ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{ gridTemplateRows: barHidden ? "0fr" : "1fr" }}
      >
      <div className="min-h-0 overflow-hidden">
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
            data-usage="tap:player"
            onClick={() => setSheetOpen(true)}
            aria-label="Open now playing"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <TrackArt track={current} small className="h-11 w-11 shrink-0 rounded-md" />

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
              // A 48px target around the 40px disc, pulled in by its own
              // margin so the bar is laid out as it was. The disc alone was
              // the target, and Next beside it 34px: the two controls most
              // often reached for with the phone in one hand.
              className="group -mx-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-text text-bg transition group-hover:scale-105">
                <IconSwap
                  on={isPlaying}
                  onIcon={<Pause size={18} fill="currentColor" />}
                  offIcon={<Play size={18} fill="currentColor" className="ml-0.5" />}
                />
                {buffering ? <WaitRing className="text-text" /> : null}
              </span>
            </button>

            <button
              onClick={next}
              disabled={index + 1 >= queue.length && repeat !== "all"}
              aria-label="Next"
              className="-mx-[7px] flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted transition hover:text-text disabled:opacity-30"
            >
              <SkipForward size={18} fill="currentColor" />
            </button>

            {/* No close button, as on Spotify (the owner's pick, Nov 2026):
                the bar stays with the last recitation, and pausing is how
                it stops. The ✕ that was here cleared the queue too, and
                until a design review it sat where a thumb going for Next
                could land on it. */}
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
      </div>
      </div>

      {/*
        Mounted only while it is open, where it used to be mounted always and
        return null. The sheet re-renders on every tick of `currentTime`, so
        leaving it mounted meant a full render a second to produce nothing —
        and unmounting is what lets the chunk stay out of the startup path.

        One difference worth knowing: the sleep-timer panel inside it no longer
        survives a close. Reopening now lands on the sheet rather than on
        whatever sub-panel was showing when it was dismissed.
      */}
      <Suspense fallback={null}>
        {sheetOpen && (
          <NowPlayingSheet
            open
            onClose={() => {
              setSheetOpen(false);
              window.dispatchEvent(new Event(PLAYER_CLOSED_EVENT));
            }}
            onLeave={() => setSheetOpen(false)}
          />
        )}
      </Suspense>
    </>
  );
}
