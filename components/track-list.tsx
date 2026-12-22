"use client";

import SurahArabic from "@/components/surah-arabic";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AudioLines, Heart, ListPlus } from "lucide-react";
import TrackArt from "@/components/track-art";
import { usePlayer } from "@/components/player-provider";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import { ayahCount, shownAsWholeSurah, surahName } from "@/lib/surahs";
import { surahRuns } from "@/lib/surah-groups";
import TrackMenu from "@/components/track-menu";
import SwipeRow from "@/components/swipe-row";
import { useToast } from "@/components/toast-provider";
import { useDownloads } from "@/components/use-downloads";
import { emitFavoriteChanged, onFavoriteChanged } from "@/lib/streak-event";
import { ArrowDownToLine } from "lucide-react";
import { newMarks } from "@/lib/new-track";

/*
 * There is no floating "Now playing" pill over the list any more. It covered
 * whatever row it sat on (seen on Home, over Most listened, while the playing
 * track wasn't even in view), and the players this copies — Spotify, Apple
 * Music, YouTube Music — have none: the mini player is "now playing", and the
 * reciter's name in the full player is the way back to where a track lives
 * (components/now-playing-sheet.tsx).
 */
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
  /**
   * The surah-number column. Off by default since Nov 2026, and on only on
   * a reciter's own page, where the number is the order their surahs come
   * in; elsewhere ("18, 67, 67" in Search's recents) it read as a ranking. Home turns it off: its
   * Recently added sits directly under the ranked Most listened, and "26, 2,
   * 36, 1" in the same column as "1, 2" read as a broken ranking.
   */
  showNumber = false,
  showRank = false,
  /**
   * Title each row with its reciter instead of its surah — on a surah's own
   * page, where every row was "Al-Kahf الكهف" and only the small grey line
   * under it told them apart.
   */
  byReciter = false,
  art = true,
  roomy = false,
  markFull = false,
  joinSurahs = false,
  ayatAtRight = false,
  markNew = true,
  startAt,
}: {
  tracks: PlayerTrack[];
  /** Off where the page around this list holds too many new ones (lib/new-track.ts). */
  markNew?: boolean;
  /**
   * Where a tapped row starts, for a list of one ayah (Search's verse rows).
   * Such a tap always goes there, and never pauses: the recitation already
   * playing may be anywhere in the surah.
   */
  startAt?: { ayah: number; seconds: Record<string, number> };
  showReciter?: boolean;
  emptyMessage?: string;
  playlistId?: string;
  onPlay?: (track: PlayerTrack) => void;
  queueFor?: (track: PlayerTrack, tracks: PlayerTrack[]) => PlayerTrack[];
  showNumber?: boolean;
  /**
   * The row's place in the list, 1 to n, in the number column: for a list
   * that *is* a ranking and says so (On repeat's sheet, the owner's pick,
   * 1 of layl-on-repeat-options.png, Dec 4 2026). Never together with
   * `showNumber`, whose surah numbers read as a broken ranking beside one.
   */
  showRank?: boolean;
  byReciter?: boolean;
  /**
   * The picture at the left. Off for a list that's all one reciter with no
   * covers of its own (a reciter page's Popular), where every row would show
   * the same face.
   */
  art?: boolean;
  /**
   * A bigger picture and bigger text, for a short list with room to give:
   * Home's Recently added (the owner's pick, Nov 26 2026, over these rows on
   * a card, as cards and as tiles). Everything a row does is unchanged.
   */
  roomy?: boolean;
  /**
   * "FULL SURAH" at the right of a whole one, on a reciter's page, where
   * whole surahs and passages of them sit in one list and the only tell was
   * a bracket in the title (the owner's pick, option 1 of
   * mockups/reciter-page/fullsurah.png, Nov 30 2026: small green capitals,
   * no tick — a tick read as "listened to"). Passages are left unmarked:
   * "indicating that it's full is what's important".
   */
  markFull?: boolean;
  /**
   * A surah in several recordings sits on one raised card, so it stands out
   * from the single rows around it (lib/surah-groups.ts): the owner's pick,
   * look 1 of mockups/reciter-page/standout.png, Nov 30 2026, over a green
   * bar and the card with a count on top. Every row keeps its shape and its
   * number. How it got here, all the same day: a heading on the surah's art
   * tile was "too loud" and "uneven" once built; the number on the first row
   * only, with no lines, was too quiet ("surahs with multiple recitations
   * should stand out more").
   */
  joinSurahs?: boolean;
  /**
   * A passage's ayat at the right, in grey, where a whole surah's mark sits,
   * and the title the surah alone: the part that differs between a surah's
   * rows is in one column. A recitation with a title of its own keeps it,
   * brackets and all.
   */
  ayatAtRight?: boolean;
}) {
  const { playTrack, playQueue, current, isPlaying, addToQueue } = usePlayer();
  const router = useRouter();
  const toast = useToast();
  const downloads = useDownloads();
  // Hearts set elsewhere (the player, another list) for a recitation here.
  useEffect(
    () =>
      onFavoriteChanged(({ trackId, favorite }) =>
        setFavorites((f) => (trackId in f && f[trackId] !== favorite ? { ...f, [trackId]: favorite } : f)),
      ),
    [],
  );
  const runs = joinSurahs ? surahRuns(tracks) : null;
  const isSaved = (url: string) =>
    typeof window !== "undefined" && downloads.saved.has(new URL(url, window.location.origin).href);

  // Favorite state is optimistic so the heart responds instantly.
  const [favorites, setFavorites] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])),
  );

  // Re-sync when the server sends a different set (e.g. after router.refresh).
  // Keyed on what the server says, not on the array: Search builds a new
  // array every render, and re-syncing on identity undid a heart just tapped.
  const serverFavorites = tracks.map((t) => `${t.id}:${t.isFavorite ? 1 : 0}`).join(",");
  useEffect(() => {
    setFavorites(
      Object.fromEntries(tracks.map((t) => [t.id, Boolean(t.isFavorite)])),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverFavorites]);

  // The phone's clock, read once: a row saved on the phone stops saying
  // New on time, and a list doesn't re-render as the clock ticks.
  const [now] = useState(() => Date.now());
  const fresh = markNew ? newMarks(tracks, now) : new Set<string>();

  async function toggleFavorite(trackId: string) {
    const nextValue = !favorites[trackId];
    setFavorites((f) => ({ ...f, [trackId]: nextValue }));
    emitFavoriteChanged(trackId, nextValue);

    const res = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId, favorite: nextValue }),
    }).catch(() => null);

    // Roll back if the server disagreed.
    if (!res || !res.ok) {
      setFavorites((f) => ({ ...f, [trackId]: !nextValue }));
      emitFavoriteChanged(trackId, !nextValue);
      return;
    }
    // Drops the router's kept copies of other screens (staleTimes): Back to
    // Favorites, or Library within 30s, drew the hearts from before.
    router.refresh();
  }

  if (tracks.length === 0) {
    return <p className="px-1 py-8 text-sm text-muted">{emptyMessage}</p>;
  }

  return (
    <>
      <ul className={joinSurahs ? undefined : "divide-y divide-border/60"}>
        {tracks.map((track, i) => {
          const run = runs?.get(i);
          const lastOfRun = run ? i === run.start + run.size - 1 : true;
          // The card's corners: the first row's top, the last row's bottom.
          const corners = !run
            ? undefined
            : `${i === run.start ? "rounded-t-2xl" : ""} ${lastOfRun ? "rounded-b-2xl" : ""}`;
          const ayat =
            ayatAtRight && track.title === surahName(track.surahNumber) ? ayatOf(track, "–") : null;
          const isCurrent = current?.id === track.id;
          // Never on a draft or a guess: its surah isn't settled yet.
          const whole = markFull && shownAsWholeSurah(track);
          const isFavorite = favorites[track.id] ?? false;
          const play = () => {
            onPlay?.(track);
            const from = startAt?.seconds[track.id];
            if (from !== undefined) {
              // Alone: the next row is the same ayah again. Never quite 0,
              // which the player takes for "wherever it is".
              playQueue([track], 0, Math.max(from, 0.01));
              return;
            }
            playTrack(track, queueFor ? queueFor(track, tracks) : tracks);
          };

          return (
            <li
              key={track.id}
              // Anchor for "view what I just added" after an import — see
              // ViewAddedTrackLink in admin-client.tsx and the :target rule in
              // globals.css.
              id={`track-${track.id}`}
              data-card-row={run ? "" : undefined}
              className={`scroll-mt-24 rounded-lg target:ring-2 target:ring-accent ${
                !joinSurahs ? "" : !run ? "border-b border-border/60" : `${i === run.start ? "mt-3" : ""} ${lastOfRun ? "mb-3" : ""}`
              }`}
            >
              {/* Swipe right to add to the queue, Spotify's gesture, on every
                  list of recitations in the app. Open to a listener too: the
                  queue lives on the phone and writes nothing to the library. */}
              <SwipeRow
                direction="right"
                tone="add"
                frameClassName={corners}
                action={
                  <>
                    <ListPlus size={18} />
                    Add to queue
                  </>
                }
                onCommit={() => {
                  addToQueue(track);
                  toast("Added to queue");
                }}
                className={`group flex items-center gap-2 px-1 py-1.5 transition sm:gap-3 sm:px-2 ${
                  isCurrent ? "bg-surface-2/60" : `hover:bg-surface-2/40 ${run ? "bg-surface" : ""}`
                }`}
              >
              {(showNumber || showRank) && (
                <span
                  aria-hidden
                  className={`flex w-6 shrink-0 justify-center text-sm tabular-nums ${showRank ? "" : "font-semibold"} ${
                    isCurrent ? "text-accent" : "text-muted"
                  }`}
                >
                  {/* Blank for a recording with no surah: its place in the
                      list here would read as a surah's number. */}
                  {showRank ? i + 1 : (track.surahNumber ?? "")}
                </span>
              )}

              {/* The whole row plays, artwork and all, as a Spotify row does
                  (Nov 2026). It was a round play button at the left with the
                  text beside it; now the picture is there. On a reciter's
                  own page the surah's number stands in front of it
                  (showNumber), in Popular and All recitations alike: the
                  owner's pick, 1 of mockups/reciter-profile/numbers.png,
                  Nov 30 2026. Popular had its place 1-5 in that column until
                  Dec 1 2026, and "1 · Ash-Shu'ara" read as surah 1 (pick 1
                  of mockups/reciter-profile/popular-rank.png). w-6: "114"
                  is 26px wide at this size. */}
              <button
                onClick={play}
                aria-label={
                  startAt
                    ? `Play ${track.reciterName} from ayah ${startAt.ayah}`
                    : isCurrent && isPlaying
                    ? "Pause"
                    : `Play ${byReciter ? `${track.reciterName}, ${trackDisplayTitle(track)}` : trackDisplayTitle(track)}`
                }
                className={`flex min-w-0 flex-1 items-center text-left ${roomy ? "min-h-14 gap-3.5" : "min-h-12 gap-3"}`}
              >
                            {art && (
                <span className="relative shrink-0">
                  <TrackArt track={track} small className={roomy ? "h-[52px] w-[52px] rounded-lg" : "h-11 w-11 rounded-md"} />
                  {isCurrent && isPlaying && (
                    <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/45">
                      <AudioLines size={18} className="text-accent" />
                    </span>
                  )}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <p
                  className={`flex items-baseline gap-2 ${roomy ? "text-[15.5px] font-medium" : "text-sm"} ${
                    isCurrent ? "font-medium text-accent" : "text-text"
                  }`}
                >
                  {byReciter ? (
                    <span className="truncate">{track.reciterName}</span>
                  ) : (
                    <>
                      <span className="truncate">{ayat ? track.title : trackDisplayTitle(track)}</span>
                      <SurahArabic number={track.surahNumber} className={`${roomy ? "text-[17px]" : "text-base"} font-normal text-muted`} />
                    </>
                  )}
                </p>
                {/* The length lives on this line, not in a column of its own:
                    at phone width that column took the room the title needed,
                    and "Aal-E-Imran" came out "Aal-E-I…" on every reciter's
                    page — where this line was otherwise empty. Still on every
                    row at every width, since it's the one place a recitation's
                    length shows before you commit to playing it; an unknown
                    one is left out rather than shown as 0:00, which would read
                    as a broken recording. */}
                <p className={`truncate ${roomy ? "mt-0.5 text-[13px]" : "text-xs"} text-muted tabular-nums`}>
                  {[
                    byReciter ? ayatOf(track) : null,
                    showReciter && !byReciter ? track.reciterName : null,
                    // Seeded tracks use the surah name as their title; don't repeat it.
                    !byReciter && track.surahName && !track.title.includes(track.surahName)
                      ? track.surahName
                      : null,
                    track.durationSeconds > 0 ? formatTime(track.durationSeconds) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || (whole || fresh.has(track.id) ? "" : " ")}
                  {/* On this line, beside the length, not at the right in
                      capitals: with a picture and the Arabic on every row the
                      right is the menu's alone (the owner's pick, 6 of
                      mockups/reciter-profile/fullsurah.png, Nov 30 2026). */}
                  {whole && (
                    <>
                      {track.durationSeconds > 0 || (showReciter && !byReciter) ? " · " : ""}
                      <span className="font-semibold text-accent">Full surah</span>
                    </>
                  )}
                  {/* Last on the line, in Full surah's green: the owner's pick,
                      1 of the Dec 5 2026 sketches (lib/new-track.ts says when). */}
                  {fresh.has(track.id) && (
                    <>
                      {whole || track.durationSeconds > 0 || (showReciter && !byReciter) || byReciter ? " · " : ""}
                      <span className="font-semibold text-accent">New</span>
                    </>
                  )}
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
              </span>
              </button>

              {/* Saved on this phone (lib/downloads.ts). */}
              {isSaved(track.audioUrl) && (
                <ArrowDownToLine
                  size={14}
                  aria-label="Downloaded"
                  className="shrink-0 text-accent"
                />
              )}

              {/* The heart is set from the ⋮ menu now; a hearted row just
                  shows it, the way Spotify marks a liked song. */}
              {isFavorite && (
                <Heart size={14} aria-label="In favorites" className="shrink-0 text-accent" fill="currentColor" />
              )}

              {/* Never on a draft: its surah is still a guess. */}
              {ayat && <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted">{ayat}</span>}

              {/* The menu is everyone's now that it holds Add to queue; the
                  rows in it that write to the library stay the owner's
                  (components/track-menu.tsx), as proxy.ts would refuse them. */}
              <TrackMenu
                track={track}
                playlistId={playlistId}
                favorite={{ on: isFavorite, toggle: () => void toggleFavorite(track.id) }}
              />
              </SwipeRow>
            </li>
          );
        })}
      </ul>

    </>
  );
}

/** "Ayat 1-10" for an excerpt; nothing for a whole surah or an untagged one. */
function ayatOf(track: PlayerTrack, dash = "-"): string | null {
  const start = track.ayahStart ?? track.ayahEnd;
  const end = track.ayahEnd ?? track.ayahStart;
  if (start === null || end === null) return null;
  const total = ayahCount(track.surahNumber);
  if (start <= 1 && total && end >= total) return null;
  return start === end ? `Ayah ${start}` : `Ayat ${start}${dash}${end}`;
}
