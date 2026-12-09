"use client";
/* eslint-disable @next/next/no-img-element */

import { ArrowDownToLine, Heart, ListMusic, Plus, Search, AudioLines } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import { useDownloads } from "@/components/use-downloads";
import { useNewPlaylist } from "@/components/new-playlist-form";
import { trackArtUrl } from "@/lib/surah-art";
import { pictureSrc } from "@/lib/picture-src";
import type { LibraryItem, PlayerTrack } from "@/lib/types";

/** Reciter chips below this many leave room for a "Find reciters" chip. */
const FIND_RECITERS_UNDER = 4;

/**
 * Library in tiles: Favorites as a night card with its covers fanned, a slim
 * Downloaded row, playlists as a three-column grid of covers, and the reciters
 * you follow as two-column chips.
 *
 * The owner's pick (3, "Tiles") from three Simulator mock-ups, Dec 6 2026:
 * the Nov 20 sections looked "plain / empty" and older than Home, Search and
 * the profile, which were redrawn after it. The Favorites card is Home's
 * streak-card navy, so the two tabs read as one app. Only reciters you
 * follow are shown — the owner, same day: "do we need reciters to follow
 * tho?" — Search has its own Reciters; with fewer than four followed a
 * dashed "Find reciters" chip opens the full list. Each section is ordered
 * by last touched (`recent`).
 *
 * The card has no play button, as the picked mock-up had none: Favorites'
 * own page plays it.
 */
export default function LibraryList({
  items,
  favorites,
  contributions = 0,
}: {
  items: LibraryItem[];
  favorites: PlayerTrack[];
  /** How many of this person's Add links are in the library; the row hides at none. */
  contributions?: number;
}) {
  const { saved } = useDownloads();
  const byRecent = (a: LibraryItem, b: LibraryItem) => b.recent - a.recent;
  const playlists = items.filter((i) => i.kind === "playlist").sort(byRecent);
  const reciters = items.filter((i) => i.kind === "reciter").sort(byRecent);
  const newPlaylist = useNewPlaylist(playlists.map((p) => p.name));

  return (
    <>
      <FavoritesCard tracks={favorites} />

      {saved.size > 0 && (
        <PrefetchLink
          href="/library/downloaded"
          className="mt-3 flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-4 text-[15px] font-semibold"
        >
          <ArrowDownToLine size={19} className="text-accent" />
          Downloaded
          <span className="ml-auto text-sm font-medium text-muted tabular-nums">{saved.size}</span>
        </PrefetchLink>
      )}

      {/* Downloaded's slim row, so Library's tiles stay the owner's pick. */}
      {contributions > 0 && (
        <PrefetchLink
          href="/library/contributions"
          className="mt-3 flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-4 text-[15px] font-semibold"
        >
          <AudioLines size={19} className="text-accent" />
          Your contributions
          <span className="ml-auto text-sm font-medium text-muted tabular-nums">{contributions}</span>
        </PrefetchLink>
      )}

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">Playlists</h2>
          {playlists.length > 0 && (
            <button
              type="button"
              onClick={newPlaylist.ask}
              className="-my-3 -mr-2 flex min-h-12 items-center px-2 text-sm text-muted"
            >
              New
            </button>
          )}
        </div>
        {/* Three across (the owner, Dec 6 2026: two across was "too big"):
            ~115px covers on a 390pt phone, Spotify's grid size. */}
        <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 md:grid-cols-6">
          {playlists.map((p) => (
            <PrefetchLink key={p.id} href={p.href} className="min-w-0">
              <PlaylistCover item={p} />
              <p className="mt-1.5 truncate text-[13.5px] font-semibold">{p.name}</p>
              <p className="text-[12px] text-muted tabular-nums">
                {p.count} {p.count === 1 ? "recitation" : "recitations"}
              </p>
            </PrefetchLink>
          ))}
          {/* Fills a gap in the last row, and is the way in when there are none. */}
          {playlists.length % 3 !== 0 || playlists.length === 0 ? (
            <button type="button" onClick={newPlaylist.ask} className="flex min-w-0 flex-col self-start text-left">
              <span className="flex aspect-square w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-border text-muted">
                <Plus size={22} />
              </span>
              <span className="mt-1.5 block truncate text-[13.5px] font-semibold">New playlist</span>
            </button>
          ) : null}
        </div>
        {newPlaylist.sheet}
      </section>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">Reciters</h2>
          <PrefetchLink href="/reciters" className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted">
            See all
          </PrefetchLink>
        </div>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {reciters.map((r) => (
            <li key={r.id} className="min-w-0">
              <PrefetchLink href={r.href} className="flex min-h-16 items-center gap-3 rounded-2xl bg-surface p-2 pr-3">
                <ReciterAvatar name={r.name} src={r.imageUrl} className="h-12 w-12 shrink-0 rounded-full" />
                <span className="line-clamp-2 min-w-0 text-[13.5px] leading-tight font-semibold">{r.name}</span>
              </PrefetchLink>
            </li>
          ))}
          {reciters.length < FIND_RECITERS_UNDER && (
            <li className="min-w-0">
              <PrefetchLink
                href="/reciters"
                className="flex min-h-16 items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-border p-2 pr-3 text-muted"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center">
                  <Search size={20} />
                </span>
                <span className="text-[13.5px] font-semibold">Find reciters</span>
              </PrefetchLink>
            </li>
          )}
        </ul>
      </section>
    </>
  );
}

/**
 * Favorites: the hearted recitations' own pictures fanned at the right of a
 * night card, the heart, name and count at the bottom left. The whole card
 * opens the list.
 */
function FavoritesCard({ tracks }: { tracks: PlayerTrack[] }) {
  const covers = [...new Set(tracks.flatMap((t) => trackArtUrl(t) ?? []))].slice(0, 4);
  const mid = (covers.length - 1) / 2;
  return (
    <PrefetchLink
      href="/library/favorites"
      aria-label="Favorites"
      className="relative block h-[156px] overflow-hidden rounded-[22px] border border-[#1c2b3a] bg-[linear-gradient(180deg,#0c1e33_0%,#0a1524_100%)]"
    >
      <div
        aria-hidden
        className="absolute inset-y-0 right-0 flex w-[58%] items-center justify-end pr-3 [mask-image:linear-gradient(to_right,transparent,black_35%)]"
      >
        {covers.map((src, i) => (
          <img
            key={src}
            src={pictureSrc(src)}
            alt=""
            className="h-[104px] w-[104px] rounded-xl object-cover shadow-[0_8px_18px_rgba(0,0,0,0.5)]"
            style={{ marginLeft: i === 0 ? 0 : -64, zIndex: i, transform: `rotate(${(i - mid) * 4}deg)` }}
          />
        ))}
      </div>
      <div className="absolute bottom-3.5 left-4">
        <Heart size={22} fill="currentColor" className="mb-2 text-accent" />
        <p className="text-[22px] font-extrabold tracking-tight">Favorites</p>
        <p className="text-[13.5px] text-[#c0c9d3] tabular-nums">
          {tracks.length === 0 ? "Nothing yet" : `${tracks.length} ${tracks.length === 1 ? "recitation" : "recitations"}`}
        </p>
      </div>
    </PrefetchLink>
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
