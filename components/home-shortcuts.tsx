"use client";

import { AudioLines } from "lucide-react";
import CoverArt from "@/components/cover-art";
import ReciterAvatar from "@/components/reciter-avatar";
import { usePlayer } from "@/components/player-provider";
import { followingSurahs } from "@/lib/following-surahs";
import { isResumableAt } from "@/lib/resume";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The top of Home: up to eight recitations as compact tiles, two to a row —
 * what you're partway through and what you play most, each once, last played
 * first (getHomeShortcuts). Spotify's shortcut grid, and it works the way that one
 * does: a tile you're partway through carries a thin progress line, the one
 * playing is lit, and a tap carries on from where you were.
 *
 * It replaced a large resume card, an "Also in progress" strip and an "On
 * repeat" grid (Nov 2026). The card was the recitation the player bar
 * already holds — the player restores it on every open — so on the owner's
 * phone the first screen said the same recitation twice, a hand apart, and
 * the usual few turned up again in the two rows under it. The playing tile
 * stays here, lit, rather than being dropped: Spotify keeps it too, and a
 * grid that reshuffled whenever something started would move a tile out
 * from under a thumb reaching for it.
 *
 * A tap plays the recitation from where this phone last heard it, then that
 * reciter's following surahs, the way an album carries on — the owner's pick
 * for resuming (Nov 2026), and now what every tile does, so the tiles don't
 * each mean something different. "On repeat" used to queue the rest of its
 * own grid instead.
 */
export default function HomeShortcuts({ tracks }: { tracks: PlayerTrack[] }) {
  const { playQueue, current, isPlaying, toggle, continueAfter, lastPositionOf, currentTime } =
    usePlayer();

  if (tracks.length === 0) return null;

  // Where this phone last heard it beats where Home was drawn: Home stays
  // mounted while you listen, so a tile still holding the server's position
  // restarted 2:00-12:00 of listening back at 2:00.
  const positionOf = (track: PlayerTrack) =>
    current?.id === track.id
      ? currentTime
      : (lastPositionOf(track.id) ?? track.resumePositionSeconds ?? 0);

  const play = (track: PlayerTrack) => {
    if (current?.id === track.id) return toggle();
    const at = positionOf(track);
    // Started in the tap itself, which is what iOS asks of a play; what
    // follows is fetched behind it, and a failed fetch costs only that.
    playQueue([track], 0, isResumableAt(at, track.durationSeconds) ? at : 0);
    fetch(`/api/reciters/${track.reciterId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (data) continueAfter(track.id, followingSurahs(track, data.tracks));
      })
      .catch(() => {});
  };

  return (
    <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {tracks.map((track, i) => {
        const isCurrent = current?.id === track.id;
        const at = positionOf(track);
        const total = track.durationSeconds;
        const partway = total > 0 && isResumableAt(at, total);
        const title = trackDisplayTitle(track);
        return (
          // `data-track-id` is how pnpm test:phone checks each recitation is
          // on Home once, against Recently added's `track-…` ids.
          <li key={track.id} data-track-id={track.id}>
            <button
              onClick={() => play(track)}
              aria-label={
                isCurrent && isPlaying ? `Pause ${title}` : `${partway ? "Resume" : "Play"} ${title}`
              }
              className={`relative flex h-14 w-full items-center gap-2.5 overflow-hidden rounded-md text-left transition active:scale-[0.98] ${
                isCurrent ? "bg-surface-2" : "bg-surface"
              }`}
            >
              {track.coverUrl ? (
                // The first row is in view the moment Home paints; see the
                // `priority` note in components/reciter-avatar.tsx.
                <CoverArt src={track.coverUrl} eager={i < 2} small className="h-14 w-14 shrink-0" />
              ) : (
                <ReciterAvatar
                  name={track.reciterName}
                  src={track.reciterPhotoUrl}
                  priority={i < 2}
                  className="h-14 w-14 shrink-0 rounded-none"
                />
              )}
              <span className="min-w-0 flex-1 leading-tight">
                <span className={`line-clamp-2 text-[13px] font-semibold ${isCurrent ? "text-accent" : ""}`}>
                  <TileTitle title={title} />
                </span>
                <span className="block truncate text-[11px] text-muted">{track.reciterName}</span>
              </span>
              {isCurrent && isPlaying ? (
                <AudioLines size={14} aria-hidden className="mr-2 shrink-0 text-accent" />
              ) : (
                <span aria-hidden className="w-1 shrink-0" />
              )}
              {/* How far in, as a line along the foot of the text: no
                  figure, the way Spotify marks an episode in this grid. The
                  time left is one tap away, in the player. */}
              {partway && (
                <span aria-hidden className="absolute right-0 bottom-0 left-14 h-[3px] bg-white/10">
                  <span
                    className="block h-full bg-accent"
                    style={{ width: `${Math.min((at / total) * 100, 100)}%` }}
                  />
                </span>
              )}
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
 * (1-104)" read "Ash-Shu'ara (1-" over "104)" (seen in the Simulator).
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
