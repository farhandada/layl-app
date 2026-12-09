"use client";

import { useState } from "react";
import BottomSheet from "@/components/bottom-sheet";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import TrackList from "@/components/track-list";
import { listenTime } from "@/lib/listen-time";
import type { PlayerTrack } from "@/lib/types";

/**
 * On repeat's "See all": the whole list as a sheet over Home.
 *
 * It was a link to the Account screen, scrolled to its copy of the list. The
 * owner disliked that (Dec 4 2026: "it just opens up to your library… or
 * your page"): Home was left behind, its place lost, for a list with no way
 * to play it whole. Of three drawn over their own Home
 * (layl-on-repeat-options.png) they picked 1, this sheet, over the section
 * growing into a card of tiles and a playlist-style page of its own: Home
 * stays where it was underneath, and a swipe down is the way back.
 *
 * The rows are Home's own data, already on the phone, so the sheet opens on
 * the tap with nothing to wait for. Ranked 1 to n, because the order is the
 * point of the list; a row plays the rest of the list after it, as the tiles
 * do.
 */
export default function OnRepeatSeeAll({ tracks }: { tracks: PlayerTrack[] }) {
  const [open, setOpen] = useState(false);
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.durationSeconds, 0) / 60);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        // The same 48px target and look as the See all links beside the
        // other headings (app/(app)/page.tsx, SectionHeading).
        className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
      >
        See all
      </button>
      {open && (
        <BottomSheet
      usage="sheet:on-repeat"
          title="On repeat"
          onClose={() => setOpen(false)}
          header={
            <div className="px-5 pt-2 pb-3">
              <h2 className="text-[22px] font-bold tracking-tight">On repeat</h2>
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {tracks.length} recitations · {listenTime(minutes)}
              </p>
              <div className="mt-4 flex gap-2.5">
                <PlayAllButton tracks={tracks} label="Play" className="flex-1" />
                <ShuffleButton tracks={tracks} className="flex-1" />
              </div>
            </div>
          }
        >
          {/* The sheet's colour under each row, where the page's would show
              as dark bands (components/swipe-row.tsx). */}
          <div className="px-3 [--swipe-row-bg:var(--color-surface)]">
            <TrackList tracks={tracks} showReciter showRank />
          </div>
        </BottomSheet>
      )}
    </>
  );
}
