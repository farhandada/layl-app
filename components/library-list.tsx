"use client";
/* eslint-disable @next/next/no-img-element */

import { ArrowDownToLine, Check, Heart, ListMusic, Pause, Play, Plus } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import { useFollowed, writeFollow } from "@/lib/follow-state";
import { useDownloads } from "@/components/use-downloads";
import { useNewPlaylist } from "@/components/new-playlist-form";
import { trackArtUrl } from "@/lib/surah-art";
import { pictureSrc } from "@/lib/picture-src";
import type { LibraryItem, PlayerTrack, ReciterSuggestion } from "@/lib/types";

/** Cards in the row of reciters; fewer followed than this and the rest are offered. */
const CARDS = 8;

/**
 * Library in sections: Favorites as a banner that plays, Downloaded under
 * it, a row of playlist covers, a row of reciters' faces.
 *
 * The owner's pick from three mock-ups (Nov 20 2026). It
 * was one list in Spotify's manner, with chips and a sort, and with one
 * favorite and nobody followed that was two rows and an empty screen under a
 * green block with a heart on it: "I just don't like the design of it". The
 * sections each have something to show at any size of library, which the
 * list did not, and Favorites plays in one tap.
 *
 * The chips and the sort went with the list. Each row is ordered by last
 * touched (`recent`), which is what "Recents" was.
 */
export default function LibraryList({
  items,
  favorites,
  suggestions,
}: {
  items: LibraryItem[];
  favorites: PlayerTrack[];
  suggestions: ReciterSuggestion[];
}) {
  const { saved } = useDownloads();
  const byRecent = (a: LibraryItem, b: LibraryItem) => b.recent - a.recent;
  const playlists = items.filter((i) => i.kind === "playlist").sort(byRecent);
  const reciters = items.filter((i) => i.kind === "reciter").sort(byRecent);
  const newPlaylist = useNewPlaylist(playlists.map((p) => p.name));
  // The row is never short of cards: the ones followed, then ones to follow.
  const offered = suggestions.slice(0, Math.max(0, CARDS - reciters.length));

  return (
    <>
      <FavoritesBanner tracks={favorites} />

      {saved.size > 0 && (
        <PrefetchLink
          href="/library/downloaded"
          className="mt-2.5 flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-4 text-[15px] font-semibold"
        >
          <ArrowDownToLine size={19} className="text-accent" />
          Downloaded
          <span className="ml-auto text-sm font-medium text-muted tabular-nums">{saved.size}</span>
        </PrefetchLink>
      )}

      <section className="mt-7">
        <div className="mb-1 flex min-h-12 items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight">Playlists</h2>
          {playlists.length > 0 && (
            <button
              type="button"
              onClick={newPlaylist.ask}
              className="-mr-2 flex min-h-12 items-center px-2 text-sm font-medium text-muted"
            >
              New
            </button>
          )}
        </div>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          {playlists.map((p) => (
            <PrefetchLink key={p.id} href={p.href} className="w-28 shrink-0">
              <PlaylistCover item={p} />
              <p className="mt-2 truncate text-sm font-semibold">{p.name}</p>
              <p className="mt-0.5 text-xs text-muted">
                {p.count} {p.count === 1 ? "recitation" : "recitations"}
              </p>
            </PrefetchLink>
          ))}
          {playlists.length === 0 && (
            <button type="button" onClick={newPlaylist.ask} className="w-28 shrink-0 text-left">
              <span className="flex aspect-square w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-border text-muted">
                <Plus size={24} />
              </span>
              <span className="mt-2 block truncate text-sm font-semibold">New playlist</span>
            </button>
          )}
        </div>
        {newPlaylist.sheet}
      </section>

      {(reciters.length > 0 || offered.length > 0) && (
        <section className="mt-6">
          <div className="mb-1 flex min-h-12 items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight">
              {reciters.length > 0 ? "Reciters" : "Reciters to follow"}
            </h2>
            <PrefetchLink href="/reciters" className="-mr-2 flex min-h-12 items-center px-2 text-sm font-medium text-muted">
              See all
            </PrefetchLink>
          </div>
          <ul className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pt-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {reciters.map((r) => (
              <li key={r.id} className="shrink-0">
                <ReciterCard id={r.id} name={r.name} photoUrl={r.imageUrl} following />
              </li>
            ))}
            {offered.map((r) => (
              <li key={r.id} className="shrink-0">
                <ReciterCard id={r.id} name={r.name} photoUrl={r.photoUrl} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * Favorites: what's in it, and a button that plays it. The pictures are the
 * hearted recitations' own, where the list had a green square with a heart.
 */
function FavoritesBanner({ tracks }: { tracks: PlayerTrack[] }) {
  const { playQueue, toggle, isPlaying, current } = usePlayer();
  const covers = [...new Set(tracks.flatMap((t) => trackArtUrl(t) ?? []))].slice(0, 3);
  const playingThis = isPlaying && current !== null && tracks.some((t) => t.id === current.id);

  return (
    <div className="relative flex h-24 items-center gap-3.5 rounded-2xl bg-gradient-to-br from-[#123c30] to-[#0f1f22] to-70% px-4">
      {/* The whole banner opens the list; the button on it plays. */}
      <PrefetchLink href="/library/favorites" aria-label="Favorites" className="absolute inset-0 rounded-2xl" />
      <div className="pointer-events-none relative h-[68px] shrink-0" style={{ width: 68 + Math.max(0, covers.length - 1) * 20 }}>
        {covers.length === 0 ? (
          <div className="flex h-[68px] w-[68px] items-center justify-center rounded-[10px] bg-black/25 text-accent">
            <Heart size={24} fill="currentColor" />
          </div>
        ) : (
          covers.map((src, i) => (
            <img
              key={src}
              src={pictureSrc(src)}
              alt=""
              className="absolute top-0 h-[68px] w-[68px] rounded-[10px] object-cover shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
              style={{ left: i * 20, zIndex: covers.length - i, filter: `brightness(${1 - i * 0.28})` }}
            />
          ))
        )}
      </div>
      <div className="pointer-events-none min-w-0 flex-1">
        <p className="text-lg font-bold tracking-tight">Favorites</p>
        <p className="mt-0.5 text-[13px] text-[#a9c9bd]">
          {tracks.length === 0 ? "Nothing yet" : `${tracks.length} ${tracks.length === 1 ? "recitation" : "recitations"}`}
        </p>
      </div>
      {tracks.length > 0 && (
        <button
          type="button"
          onClick={() => (playingThis ? toggle() : playQueue(tracks, 0))}
          aria-label={playingThis ? "Pause" : "Play Favorites"}
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-black transition-transform active:scale-95"
        >
          {playingThis ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
      )}
    </div>
  );
}

/** A playlist's cover: four of its pictures when it has four different ones. */
function PlaylistCover({ item }: { item: LibraryItem }) {
  const covers = item.covers ?? [];
  const box = "aspect-square w-full overflow-hidden rounded-xl bg-surface-2";
  if (covers.length >= 4) {
    return (
      <div className={`${box} grid grid-cols-2 grid-rows-2`}>
        {covers.slice(0, 4).map((src) => (
          <img key={src} src={pictureSrc(src)} alt="" loading="lazy" className="h-full w-full object-cover" />
        ))}
      </div>
    );
  }
  const one = covers[0] ?? item.imageUrl;
  return (
    <div className={`${box} flex items-center justify-center text-muted`}>
      {one ? <img src={pictureSrc(one)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ListMusic size={26} />}
    </div>
  );
}

/**
 * A reciter on a card, with Follow at its foot: Spotify's "artists you might
 * like" row. The owner's pick from four mock-ups (Nov 22 2026), after saying
 * of the faces with a green pill under each that they didn't like it: four
 * solid green pills outshouted the screen, and a name on two lines put its
 * pill lower than the next one's. Here every name has two lines' room, so
 * every button sits on one line, and Follow is a quiet grey that turns to a
 * ✓ Following.
 *
 * A tap turns it into Following that stays put, and a tap on that unfollows.
 * It used to re-fetch Library on the tap, which moved the reciter up into the
 * followed row and slid another suggestion under the thumb — the owner: "you
 * press follow … the follow button goes away" (Nov 22 2026). The row is
 * redrawn the next time Library loads; until then lib/follow-state.ts keeps
 * every screen's button agreeing with the tap. A followed reciter shows
 * Following too, so it can be undone here.
 */
function ReciterCard({
  id,
  name,
  photoUrl,
  following = false,
}: {
  id: string;
  name: string;
  photoUrl: string | null;
  following?: boolean;
}) {
  const followed = useFollowed(id, following);
  const toast = useToast();
  const toggle = () =>
    void writeFollow(id, !followed, () => toast("Couldn't update. Check your connection and try again.", { failed: true }));

  return (
    <div className="flex w-32 flex-col items-center rounded-2xl border border-border/70 bg-surface px-2.5 pt-3.5 pb-1 text-center">
      <PrefetchLink href={`/reciter/${id}`} className="flex w-full flex-col items-center">
        <ReciterAvatar name={name} src={photoUrl} className="h-[72px] w-[72px] rounded-full" />
        <span className="mt-2 line-clamp-2 flex min-h-[2.5em] items-start text-[13px] leading-tight font-semibold">
          {name}
        </span>
      </PrefetchLink>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={followed}
        aria-label={`${followed ? "Unfollow" : "Follow"} ${name}`}
        className="flex min-h-12 w-full items-center justify-center transition active:scale-95"
      >
        <span
          // Outlined, as Follow is on Discover and on a reciter's page: one
          // Follow button across the app.
          className={`flex h-8 w-full items-center justify-center gap-1 rounded-full text-[13px] font-semibold transition-colors ${
            followed ? "text-muted" : "border border-text/30 text-text"
          }`}
        >
          {followed && <Check size={13} strokeWidth={3} />}
          {followed ? "Following" : "Follow"}
        </span>
      </button>
    </div>
  );
}
