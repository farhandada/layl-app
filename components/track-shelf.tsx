"use client";

import TrackArt from "@/components/track-art";
import ReciterAvatar from "@/components/reciter-avatar";
import { Pause, Play } from "lucide-react";
import SurahArabic from "@/components/surah-arabic";
import { usePlayer } from "@/components/player-provider";
import { followingSurahs } from "@/lib/following-surahs";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/** Below this a saved position is a false start, as lib/queries.ts judges it. */
const PARTWAY_FROM_SECONDS = 30;

/**
 * Play a recitation the way Home does: from where this phone last heard it,
 * then that reciter's following surahs, the way an album carries on. Tapping
 * the one already playing pauses it.
 *
 * Started in the tap itself, which is what iOS asks of a play; what follows
 * is fetched behind it. Until Nov 2026 a resumed recitation played alone and
 * ended in silence; carrying on with the reciter's next surahs was the owner's
 * pick over stopping, or over moving on to the next half-finished recitation.
 * A failed fetch costs only that: it ends where it used to. The position this
 * phone last heard beats the one Home was drawn with: Home stays mounted
 * while you listen, so going back to a card you'd listened on from 2:00 to
 * 12:00 restarted it at 2:00.
 */
export function useResumeThenReciter() {
  const { playQueue, current, toggle, continueAfter, lastPositionOf } = usePlayer();
  return (track: PlayerTrack) => {
    if (current?.id === track.id) return toggle();
    playQueue([track], 0, lastPositionOf(track.id) ?? track.resumePositionSeconds ?? 0);
    fetch(`/api/reciters/${track.reciterId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (data) continueAfter(track.id, followingSurahs(track, data.tracks));
      })
      .catch(() => {});
  };
}

/**
 * Where a card should say a recitation is: for the one loaded in the player,
 * where it is this moment (the context's `currentTime`, a few times a
 * second); for the rest, where this phone last reported it. The pill on
 * Home read the reported place for the one playing too, so its "9:51 left"
 * moved only every 15s (the owner, Dec 12 2026: "more live").
 */
export function useHeardOf(): (track: PlayerTrack) => { heard?: number; length?: number } {
  const { current, currentTime, duration, lastPositionOf } = usePlayer();
  return (track) =>
    current?.id === track.id && currentTime > 0
      ? { heard: currentTime, length: duration || undefined }
      : { heard: lastPositionOf(track.id) };
}

/**
 * How far into a track, as a card says it: time left once partway, else its
 * length. From where this phone last heard it when it has, not where Home was
 * drawn: Home stays mounted while you listen, so a card went on saying "9:51
 * left" after the recitation had moved on.
 */
export function progressOf(track: PlayerTrack, heard?: number, length?: number) {
  const position = heard ?? track.resumePositionSeconds ?? 0;
  const total = track.durationSeconds || length || 0;
  const partway = position >= PARTWAY_FROM_SECONDS;
  const percent = total > 0 ? Math.min((position / total) * 100, 100) : 0;
  const remaining = total > 0 ? Math.max(total - position, 0) : 0;
  // Duration is unknown until the track has been played once.
  const label = !partway
    ? total > 0
      ? formatTime(total)
      : ""
    : total > 0
      ? remaining > 0
        ? `${formatTime(remaining)} left`
        : "Almost done"
      : `${formatTime(position)} in`;
  return { partway, percent, label };
}

export function TrackCover({
  track,
  eager = false,
  lifted = false,
  className,
}: {
  track: PlayerTrack;
  eager?: boolean;
  /** See TrackArt: only where something is drawn over the bottom corners. */
  lifted?: boolean;
  className: string;
}) {
  // Eager only where a card is in view on first paint — see the `priority`
  // note in components/reciter-avatar.tsx.
  return <TrackArt track={track} eager={eager} small lifted={lifted} className={className} />;
}

/**
 * A row of square recitation cards that scrolls sideways: Home's "Also in
 * progress" and its timed shelves (Al-Kahf on Friday, Before sleep), one
 * component so the cards are the same size, the same tap and the same
 * progress line wherever they appear.
 *
 * `byReciter` titles each card with its reciter, for a shelf that is one
 * surah by several reciters: "Al-Kahf" on eight cards in a row says nothing
 * eight times, and the reciter is the choice being made.
 */
export function TrackShelf({
  tracks,
  byReciter = false,
  eagerFirst = false,
  small = false,
  className = "",
}: {
  tracks: PlayerTrack[];
  byReciter?: boolean;
  eagerFirst?: boolean;
  /**
   * 112px cards, not 128: Home's Also in progress, where the owner picked
   * this shelf "just too big" at its first size (Nov 26 2026). Three fill a
   * phone's width and a fourth shows its edge.
   */
  small?: boolean;
  className?: string;
}) {
  const { current, isPlaying } = usePlayer();
  const heardOf = useHeardOf();
  const play = useResumeThenReciter();
  return (
    // Horizontal scroll keeps this to one row however many there are.
    //
    // `scroll-px` has to match the padding. The strip bleeds to both screen
    // edges and holds its inset as padding, but a snap position is measured
    // against the scrollport, which starts outside that padding — so the
    // mandatory snap on load pulled the first card flush to the edge of the
    // screen and ate the inset, leaving it out of line with the heading above
    // it. Scroll padding is what moves the snap line in to meet it.
    <ul
      className={`-mx-4 flex snap-x snap-mandatory scroll-px-4 ${small ? "gap-2.5" : "gap-3"} overflow-x-auto px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8 ${className}`}
    >
      {tracks.map((track, i) => {
        const { heard, length } = heardOf(track);
        const { partway, percent, label } = progressOf(track, heard, length);
        const isCurrent = current?.id === track.id;
        const title = trackDisplayTitle(track);
        return (
          // Narrow enough that a third card peeks in at the right edge on a
          // phone — at w-40 two filled the row exactly and the strip read as
          // static, hiding the fact that it scrolls.
          <li key={track.id} className={`${small ? "w-28" : "w-32"} shrink-0 snap-start`}>
            <button
              onClick={() => play(track)}
              className="group w-full text-left"
              aria-label={
                isCurrent && isPlaying
                  ? `Pause ${title}, ${track.reciterName}`
                  : `${partway ? "Resume" : "Play"} ${title}, ${track.reciterName}`
              }
            >
              <span className="relative block">
                {/* The surah's picture, not the reciter's: a shelf is often one
                    reciter's, and two cards of the same face were told apart
                    only by the small print under them (walk of the app, Nov
                    25 2026; Popular made the same choice the day before). A
                    recitation's own cover still wins. */}
                <TrackCover
                  track={{ ...track, reciterPhotoUrl: null }}
                  eager={eagerFirst && i === 0}
                  lifted
                  className="aspect-square w-full rounded-xl"
                />
                {/* Whose voice, in the corner: with the surah's picture, two
                    reciters' Al-Kahf were the same card (Simulator, Nov 25
                    2026). The owner's pick over leaving it. Not over a cover,
                    which is usually the reciter already. */}
                {!track.coverUrl && (
                  <ReciterAvatar
                    name={track.reciterName}
                    src={track.reciterPhotoUrl}
                    className="absolute bottom-2 left-2 h-8 w-8 rounded-full text-[11px] shadow-lg ring-2 ring-surface"
                  />
                )}
                <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-accent text-black shadow-lg transition group-hover:scale-105">
                  {isCurrent && isPlaying ? (
                    <Pause size={15} fill="currentColor" />
                  ) : (
                    <Play size={15} fill="currentColor" className="ml-0.5" />
                  )}
                </span>
              </span>

              {byReciter ? (
                // Two lines kept for every name, so "Abdulbasit Abdulsamad"
                // wrapping doesn't leave his card's time lower than the rest
                // (seen in the Simulator).
                <span
                  className={`mt-2 line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium ${isCurrent ? "text-accent" : ""}`}
                >
                  {track.reciterName}
                </span>
              ) : (
                <>
                  <span className={`mt-2 block truncate text-sm font-medium ${isCurrent ? "text-accent" : ""}`}>
                    {title}
                  </span>
                  {/* Its own line here: beside the title, in a 128px card, it
                      cut "Al-Baqarah (1-53)" down to "Al-Baqarah (…". Only
                      under a cover of its own: the surah's picture already
                      is the name in Arabic. */}
                  {track.coverUrl && (
                    <SurahArabic number={track.surahNumber} className="mt-0.5 block text-left text-base text-muted" />
                  )}
                  <span className="block truncate text-xs text-muted">{track.reciterName}</span>
                </>
              )}

              {/* The bar's line is kept when there's nothing to show, so every
                  card in a row is the same height. */}
              <span
                className={`mt-1.5 block h-1 w-full overflow-hidden rounded-full ${partway ? "bg-surface-2" : ""}`}
              >
                {partway && <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />}
              </span>
              <span className="mt-1 block text-xs text-muted tabular-nums">{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
