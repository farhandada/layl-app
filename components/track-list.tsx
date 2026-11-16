"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Disc3, Heart, Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import { scrollBehavior } from "@/lib/motion";
import TrackMenu from "@/components/track-menu";
import { useCanEdit } from "@/components/role-provider";

/**
 * How much of the viewport's bottom edge the fixed player bar + bottom nav
 * stack covers, so "is the current track on screen" doesn't count a row
 * that's scrolled to underneath them. Rough rather than exact — see the
 * "clears the fixed player + nav stack" padding in app/(app)/layout.tsx,
 * which this deliberately stays close to.
 */
const PLAYER_STACK_ROOT_MARGIN = "0px 0px -180px 0px";

export default function TrackList({
  tracks,
  showReciter = false,
  emptyMessage = "Nothing here yet.",
  /** Set when this list *is* a playlist, enabling "remove from this playlist". */
  playlistId,
  /**
   * Told which track a tap started, for a caller that records presses —
   * "Recent searches" in components/search-client.tsx. Only the two controls
   * that begin playback report; the heart and the menu are not "the thing you
   * pressed".
   */
  onPlay,
  /**
   * What plays after a tapped row, when it isn't simply the rest of this
   * list. Search uses it: its results are one surah by several reciters as
   * often as not, and "next up" being the same surah again is never wanted.
   */
  queueFor,
}: {
  tracks: PlayerTrack[];
  showReciter?: boolean;
  emptyMessage?: string;
  playlistId?: string;
  onPlay?: (track: PlayerTrack) => void;
  queueFor?: (track: PlayerTrack, tracks: PlayerTrack[]) => PlayerTrack[];
}) {
  const { playTrack, current, isPlaying } = usePlayer();

  // Whether the currently-playing row has scrolled off screen — the only time
  // a "jump to it" button earns its place. Watched with an IntersectionObserver
  // rather than a scroll listener so a long list (114 tracks on a busy
  // reciter's page) costs nothing per scroll frame.
  const [currentOutOfView, setCurrentOutOfView] = useState(false);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const currentRowRef = useCallback((node: HTMLLIElement | null) => {
    observerRef.current?.disconnect();
    if (!node) return;
    observerRef.current = new IntersectionObserver(
      ([entry]) => setCurrentOutOfView(!entry.isIntersecting),
      { rootMargin: PLAYER_STACK_ROOT_MARGIN },
    );
    observerRef.current.observe(node);
  }, []);
  useEffect(() => () => observerRef.current?.disconnect(), []);

  // Favorite state is optimistic so the heart responds instantly.
  const canEdit = useCanEdit();
  const [favorites, setFavorites] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])),
  );

  // Re-sync when the server sends a different set (e.g. after router.refresh).
  useEffect(() => {
    setFavorites(
      Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])),
    );
  }, [tracks]);

  async function toggleFavorite(trackId: string) {
    const nextValue = !favorites[trackId];
    setFavorites((f) => ({ ...f, [trackId]: nextValue }));

    const res = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId, favorite: nextValue }),
    }).catch(() => null);

    // Roll back if the server disagreed.
    if (!res || !res.ok) {
      setFavorites((f) => ({ ...f, [trackId]: !nextValue }));
    }
  }

  if (tracks.length === 0) {
    return <p className="px-1 py-8 text-sm text-muted">{emptyMessage}</p>;
  }

  const showJumpToCurrent =
    currentOutOfView &&
    current !== null &&
    tracks.some((t) => t.id === current.id);

  return (
    <>
      <ul className="divide-y divide-border/60">
        {tracks.map((track, i) => {
          const isCurrent = current?.id === track.id;
          const isFavorite = favorites[track.id] ?? false;
          const play = () => {
            onPlay?.(track);
            playTrack(track, queueFor ? queueFor(track, tracks) : tracks);
          };

          return (
            <li
              key={track.id}
              ref={isCurrent ? currentRowRef : undefined}
              // Anchor for "view what I just added" after an import — see
              // ViewAddedTrackLink in admin-client.tsx and the :target rule in
              // globals.css.
              id={`track-${track.id}`}
              className={`group flex scroll-mt-24 items-center gap-2 rounded-lg px-1 py-1.5 transition target:ring-2 target:ring-accent sm:gap-3 sm:px-2 ${
                isCurrent ? "bg-surface-2/60" : "hover:bg-surface-2/40"
              }`}
            >
              <span
                aria-hidden
                className={`w-5 shrink-0 text-right font-mono text-xs ${
                  isCurrent ? "text-accent" : "text-muted"
                }`}
              >
                {track.surahNumber ?? i + 1}
              </span>

              {/* Always drawn, never on hover: this app is used from a phone, and
                a hover-only play button is a control that never appears there. */}
              <button
                onClick={play}
                aria-label={
                  isCurrent && isPlaying ? "Pause" : `Play ${track.title}`
                }
                className="flex h-12 w-12 shrink-0 items-center justify-center"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                    isCurrent
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface-2 text-text group-hover:border-accent group-hover:text-accent"
                  }`}
                >
                  {isCurrent && isPlaying ? (
                    <Pause size={15} fill="currentColor" />
                  ) : (
                    // Nudged right: a triangle's visual centre sits left of its box.
                    <Play size={15} fill="currentColor" className="ml-0.5" />
                  )}
                </span>
              </button>

              <button onClick={play} className="min-w-0 flex-1 text-left">
                <p
                  className={`truncate text-sm ${
                    isCurrent ? "font-medium text-accent" : "text-text"
                  }`}
                >
                  {trackDisplayTitle(track)}
                </p>
                <p className="truncate text-xs text-muted">
                  {[
                    showReciter ? track.reciterName : null,
                    // Seeded tracks use the surah name as their title; don't repeat it.
                    track.surahName && !track.title.includes(track.surahName)
                      ? track.surahName
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || " "}
                </p>

                {/* Show what detection guessed, so review is an informed choice. */}
                {track.needsReview && (
                  <p className="mt-0.5 truncate text-[11px] text-amber-400">
                    {track.surahNumber
                      ? `Guess: ${track.surahName ?? `Surah ${track.surahNumber}`}` +
                        (track.ayahStart
                          ? ` ${track.ayahStart}${
                              track.ayahEnd && track.ayahEnd !== track.ayahStart
                                ? `–${track.ayahEnd}`
                                : ""
                            }`
                          : "") +
                        (track.detectionConfidence
                          ? ` · ${Math.round(track.detectionConfidence * 100)}% from ${
                              track.detectionMethod === "ocr"
                                ? "captions"
                                : "audio"
                            }`
                          : "")
                      : "No surah identified"}
                  </p>
                )}
              </button>

              {/* Shown at every width — on a phone this is the only place the
                length of a recitation appears before you commit to playing it.
                An unknown duration keeps the column and says so: a dash is
                honest, and 0:00 would read as a broken recording. */}
              <span
                className={`shrink-0 font-mono text-xs tabular-nums ${
                  track.durationSeconds > 0 ? "text-muted" : "text-muted/50"
                }`}
              >
                {track.durationSeconds > 0
                  ? formatTime(track.durationSeconds)
                  : "—"}
              </span>

              {canEdit && (
              <button
                onClick={() => toggleFavorite(track.id)}
                aria-label={
                  isFavorite ? "Remove from favorites" : "Add to favorites"
                }
                aria-pressed={isFavorite}
                className="shrink-0 rounded-full p-1.5 transition"
              >
                <Heart
                  size={16}
                  className={isFavorite ? "text-accent" : "text-muted"}
                  fill={isFavorite ? "currentColor" : "none"}
                />
              </button>
              )}

              {/* Favorites and every menu item write to the library, which a
                  listener can't (proxy.ts). */}
              {canEdit && <TrackMenu track={track} playlistId={playlistId} />}
            </li>
          );
        })}
      </ul>

      {/* Appears only once the playing row has scrolled off screen — the
          affordance other players give a long list, so getting back to where
          you are doesn't mean re-finding a row among a hundred others. Scrolls
          to it without selecting or opening it, same as tapping a track in
          NowPlayingSheet's queue does not restart playback of the one already
          current.
          Where it floats is the whole design, because on a phone a row runs
          the full width of the screen and anything over the list is over
          something. In the corner, 22px clear of the player, it sat on a
          row's duration, heart and menu; centred at the same height it sat on
          the title instead (measured at 375pt: pill 118-257, titles 104-182).
          So it sits low and centred, 3px above the player, where 29 of its
          42px are inside the fade the layout already draws over the list —
          the rows there are dissolving into the player and nobody is reading
          or pressing them. The offset is the stack's measured height (127px
          plus the home-indicator inset), so it moves if PlayerBar or
          BottomNav change height. */}
      {showJumpToCurrent && (
        <button
          onClick={() =>
            document
              .getElementById(`track-${current!.id}`)
              ?.scrollIntoView({ behavior: scrollBehavior(), block: "center" })
          }
          aria-label="Scroll to the track that's playing"
          data-bottom-stack
          className="fixed bottom-[calc(8.125rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 md:right-4 md:bottom-36 md:left-auto md:translate-x-0 items-center gap-2 rounded-full border border-accent bg-surface px-4 py-2.5 text-sm font-medium text-accent shadow-lg transition hover:scale-105"
        >
          <Disc3 size={16} />
          Now playing
        </button>
      )}
    </>
  );
}
