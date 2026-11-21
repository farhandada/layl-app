"use client";
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, Heart, ListMusic, Loader2, Pause, Play, Plus } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import { useDownloads } from "@/components/use-downloads";
import { useNewPlaylist } from "@/components/new-playlist-form";
import { trackArtUrl } from "@/lib/surah-art";
import type { LibraryItem, PlayerTrack, ReciterSuggestion } from "@/lib/types";

/** Faces in a row of reciters; fewer followed than this and the rest are offered. */
const FACES = 4;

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
  const newPlaylist = useNewPlaylist();
  // The row is never short of faces: the ones followed, then ones to follow.
  const offered = suggestions.slice(0, Math.max(0, FACES - reciters.length));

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
              onClick={newPlaylist.create}
              disabled={newPlaylist.busy}
              className="-mr-2 flex min-h-12 items-center px-2 text-sm font-medium text-muted"
            >
              {newPlaylist.error ?? "New"}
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
            <button
              type="button"
              onClick={newPlaylist.create}
              disabled={newPlaylist.busy}
              className="w-28 shrink-0 text-left"
            >
              <span className="flex aspect-square w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-border text-muted">
                {newPlaylist.busy ? <Loader2 size={22} className="animate-spin" /> : <Plus size={24} />}
              </span>
              <span className="mt-2 block truncate text-sm font-semibold">
                {newPlaylist.error ?? "New playlist"}
              </span>
            </button>
          )}
        </div>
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
          <ul className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6">
            {reciters.map((r) => (
              <li key={r.id}>
                <Face id={r.id} name={r.name} photoUrl={r.imageUrl} />
              </li>
            ))}
            {offered.map((r) => (
              <li key={r.id}>
                <Face id={r.id} name={r.name} photoUrl={r.photoUrl} offer />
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
              src={src}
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
          <img key={src} src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
        ))}
      </div>
    );
  }
  const one = covers[0] ?? item.imageUrl;
  return (
    <div className={`${box} flex items-center justify-center text-muted`}>
      {one ? <img src={one} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ListMusic size={26} />}
    </div>
  );
}

/**
 * A reciter's face and name. One being offered has Follow under it, which
 * follows on the tap and puts it back if the server says no, as
 * components/follow-button.tsx does; then Library is fetched again, so the
 * row is the same row everywhere it has been kept.
 */
function Face({ id, name, photoUrl, offer = false }: { id: string; name: string; photoUrl: string | null; offer?: boolean }) {
  const [followed, setFollowed] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const follow = () => {
    if (followed) return;
    setFollowed(true);
    fetch("/api/follows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reciterId: id, follow: true }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`follow answered ${res.status}`);
        router.refresh();
      })
      .catch(() => {
        setFollowed(false);
        toast("Couldn't update. Check your connection and try again.");
      });
  };

  return (
    <div className="flex flex-col items-center text-center">
      <PrefetchLink href={`/reciter/${id}`} className="flex w-full flex-col items-center">
        <ReciterAvatar name={name} src={photoUrl} className="h-[70px] w-[70px] rounded-full" />
        <span className="mt-1.5 line-clamp-2 text-xs leading-tight font-medium">{name}</span>
      </PrefetchLink>
      {offer && (
        <button
          type="button"
          onClick={follow}
          aria-pressed={followed}
          className="-mt-2 flex min-h-12 w-full items-center justify-center text-xs font-semibold text-accent"
        >
          {followed ? "Following" : "Follow"}
        </button>
      )}
    </div>
  );
}
