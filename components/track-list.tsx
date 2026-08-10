"use client";

import { useEffect, useState } from "react";
import { Heart, Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import TrackMenu from "@/components/track-menu";

export default function TrackList({
  tracks,
  showReciter = false,
  emptyMessage = "Nothing here yet.",
  /** Set when this list *is* a playlist, enabling "remove from this playlist". */
  playlistId,
}: {
  tracks: PlayerTrack[];
  showReciter?: boolean;
  emptyMessage?: string;
  playlistId?: string;
}) {
  const { playTrack, current, isPlaying } = usePlayer();

  // Favorite state is optimistic so the heart responds instantly.
  const [favorites, setFavorites] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])),
  );

  // Re-sync when the server sends a different set (e.g. after router.refresh).
  useEffect(() => {
    setFavorites(Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])));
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

  return (
    <ul className="divide-y divide-border/60">
      {tracks.map((track, i) => {
        const isCurrent = current?.id === track.id;
        const isFavorite = favorites[track.id] ?? false;

        return (
          <li
            key={track.id}
            className={`group flex items-center gap-3 rounded-lg px-2 py-2.5 transition ${
              isCurrent ? "bg-surface-2/60" : "hover:bg-surface-2/40"
            }`}
          >
            <button
              onClick={() => playTrack(track, tracks)}
              aria-label={isCurrent && isPlaying ? "Pause" : `Play ${track.title}`}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
            >
              {isCurrent && isPlaying ? (
                <Pause size={16} className="text-accent" fill="currentColor" />
              ) : (
                <>
                  <span
                    className={`font-mono text-xs group-hover:hidden ${
                      isCurrent ? "text-accent" : "text-muted"
                    }`}
                  >
                    {track.surahNumber ?? i + 1}
                  </span>
                  <Play
                    size={16}
                    fill="currentColor"
                    className="hidden text-text group-hover:block"
                  />
                </>
              )}
            </button>

            <button
              onClick={() => playTrack(track, tracks)}
              className="min-w-0 flex-1 text-left"
            >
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
                            track.detectionMethod === "ocr" ? "captions" : "audio"
                          }`
                        : "")
                    : "No surah identified"}
                </p>
              )}
            </button>

            {track.durationSeconds > 0 && (
              <span className="hidden font-mono text-xs text-muted sm:block">
                {formatTime(track.durationSeconds)}
              </span>
            )}

            <button
              onClick={() => toggleFavorite(track.id)}
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              aria-pressed={isFavorite}
              className="shrink-0 rounded-full p-1.5 transition"
            >
              <Heart
                size={16}
                className={isFavorite ? "text-accent" : "text-muted"}
                fill={isFavorite ? "currentColor" : "none"}
              />
            </button>

            <TrackMenu track={track} playlistId={playlistId} />
          </li>
        );
      })}
    </ul>
  );
}
