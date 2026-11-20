"use client";

import CoverArt from "@/components/cover-art";
import ReciterAvatar from "@/components/reciter-avatar";
import { usePlayer } from "@/components/player-provider";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The recitations this account plays most, as a two-column grid of compact
 * tiles — Spotify's quick-access shortcuts at the top of its Home. The owner
 * plays the same few on repeat (their answer, Nov 2026), and before this the
 * only way back to one that was finished, not paused, was searching for it.
 *
 * A tap plays it from where it was left and queues the rest of the grid after
 * it, so the usual set carries on the way a playlist would.
 */
export default function OnRepeat({ tracks }: { tracks: PlayerTrack[] }) {
  const { playQueue, current, isPlaying, toggle, lastPositionOf } = usePlayer();
  if (tracks.length < 2) return null;

  return (
    <ul className="grid grid-cols-2 gap-2">
      {tracks.map((track, i) => {
        const isCurrent = current?.id === track.id;
        return (
          <li key={track.id}>
            <button
              onClick={() =>
                isCurrent
                  ? toggle()
                  : playQueue(tracks, i, lastPositionOf(track.id) ?? track.resumePositionSeconds ?? 0)
              }
              aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
              className={`flex h-14 w-full items-center gap-2.5 overflow-hidden rounded-md text-left transition active:scale-[0.98] ${
                isCurrent ? "bg-surface-2" : "bg-surface"
              }`}
            >
              {track.coverUrl ? (
                <CoverArt src={track.coverUrl} small className="h-14 w-14 shrink-0" />
              ) : (
                <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} className="h-14 w-14 shrink-0 rounded-none" />
              )}
              <span className="min-w-0 flex-1 pr-2 leading-tight">
                <span className={`line-clamp-2 text-[13px] font-semibold ${isCurrent ? "text-accent" : ""}`}>
                  <TileTitle title={trackDisplayTitle(track)} />
                </span>
                <span className="block truncate text-[11px] text-muted">{track.reciterName}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The title with its ayah range kept whole. In a tile this narrow the hyphen
 * inside the range was the line break the browser chose, so "Ash-Shu'ara
 * (1-104)" read "Ash-Shu'ara (1-" over "104)" (seen in the Simulator, Nov 2026).
 */
function TileTitle({ title }: { title: string }) {
  const at = title.lastIndexOf(" (");
  if (at < 0) return title;
  return (
    <>
      {title.slice(0, at)} <span className="whitespace-nowrap">{title.slice(at + 1)}</span>
    </>
  );
}
