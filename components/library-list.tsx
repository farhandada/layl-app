"use client";

import { useState } from "react";
import { ArrowUpDown, Heart, ListMusic, Plus } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import DownloadedRow from "@/components/downloaded-row";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useDownloads } from "@/components/use-downloads";
import type { LibraryItem } from "@/lib/types";

type Chip = "playlists" | "reciters" | "downloaded";
type Sort = "recents" | "alphabetical";

/**
 * Library as one list, Spotify's "Your Library" (the owner's pick, Nov 2026):
 * Favorites pinned at the top the way Liked Songs is, Downloaded under it once
 * something is saved, then your playlists and the reciters you follow
 * together, sorted by Recents or A–Z. Chips narrow it to one kind; tapping
 * the chip again puts everything back.
 *
 * Until then Library was "Collections" and a strip of every reciter in the
 * app — the same people as the full reciters list — with "Recently played"
 * under it. Recents order is what replaced that last one.
 */
export default function LibraryList({
  items,
  favoritesCount,
}: {
  items: LibraryItem[];
  favoritesCount: number;
}) {
  const [chip, setChip] = useState<Chip | null>(null);
  const [sort, setSort] = useState<Sort>("recents");
  const [sorting, setSorting] = useState(false);
  const { saved } = useDownloads();

  const followsAny = items.some((i) => i.kind === "reciter");
  const chips: Chip[] = ["playlists", "reciters", ...(saved.size > 0 ? (["downloaded"] as const) : [])];
  const shown = items
    .filter((i) => chip === null || (chip === "playlists" && i.kind === "playlist") || (chip === "reciters" && i.kind === "reciter"))
    .sort((a, b) => (sort === "recents" ? b.recent - a.recent : a.name.localeCompare(b.name)));

  const showFavorites = chip === null || chip === "playlists";
  const showDownloaded = chip === null || chip === "downloaded";
  const showFind = !followsAny && (chip === null || chip === "reciters");

  return (
    <>
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {chips.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setChip(chip === c ? null : c)}
            aria-pressed={chip === c}
            className={`flex min-h-9 shrink-0 items-center rounded-full px-4 text-sm font-medium transition ${
              chip === c ? "bg-accent text-black" : "bg-surface-2 text-text"
            }`}
          >
            {c === "playlists" ? "Playlists" : c === "reciters" ? "Reciters" : "Downloaded"}
          </button>
        ))}
      </div>

      {chip !== "downloaded" && (
        <button
          type="button"
          onClick={() => setSorting(true)}
          className="-ml-1 mb-1 flex min-h-12 items-center gap-2 px-1 text-sm font-medium text-text"
        >
          <ArrowUpDown size={15} className="text-muted" />
          {sort === "recents" ? "Recents" : "Alphabetical"}
        </button>
      )}

      <ul className="divide-y divide-border/60">
        {showFavorites && (
          <li>
            <PrefetchLink
              href="/library/favorites"
              className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
            >
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-accent to-accent-soft text-black">
                <Heart size={20} fill="currentColor" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">Favorites</p>
                <p className="text-xs text-muted">
                  Playlist · {favoritesCount} {favoritesCount === 1 ? "recitation" : "recitations"}
                </p>
              </div>
            </PrefetchLink>
          </li>
        )}

        {showDownloaded && <DownloadedRow />}

        {chip !== "downloaded" &&
          shown.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <PrefetchLink
                href={item.href}
                className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
              >
                {item.kind === "reciter" ? (
                  // Round for a person, square for a list — Spotify's way of
                  // telling the two apart in one list without a label.
                  <ReciterAvatar name={item.name} src={item.imageUrl} className="h-14 w-14 shrink-0 rounded-full" />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <ListMusic size={20} />
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">{item.name}</p>
                  <p className="truncate text-xs text-muted">
                    {item.kind === "reciter" ? "Reciter" : "Playlist"} · {item.count}{" "}
                    {item.count === 1 ? "recitation" : "recitations"}
                  </p>
                </div>
              </PrefetchLink>
            </li>
          ))}

        {showFind && (
          <li>
            <PrefetchLink
              href="/reciters"
              className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
            >
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text">
                <Plus size={22} />
              </div>
              <p className="min-w-0 flex-1 truncate text-[15px] font-medium">Follow reciters</p>
            </PrefetchLink>
          </li>
        )}
      </ul>

      {sorting && (
        <BottomSheet title="Sort by" onClose={() => setSorting(false)}>
          <SheetRow
            label="Recents"
            trailing={sort === "recents" ? <span className="text-accent">✓</span> : undefined}
            onClick={() => {
              setSort("recents");
              setSorting(false);
            }}
          />
          <SheetRow
            label="Alphabetical"
            trailing={sort === "alphabetical" ? <span className="text-accent">✓</span> : undefined}
            onClick={() => {
              setSort("alphabetical");
              setSorting(false);
            }}
          />
        </BottomSheet>
      )}
    </>
  );
}
