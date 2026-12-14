import BackButton from "@/components/back-button";
import { Heart } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { getFavorites } from "@/lib/queries";
import { trackArtUrl } from "@/lib/surah-art";
import { pictureSrc } from "@/lib/picture-src";
import { listenTime } from "@/lib/listen-time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Favorites · Layl" };

/**
 * Favorites as a destination of its own, laid out like a playlist.
 *
 * A static segment, so it resolves ahead of /library/[id] — no playlist can
 * take this path, since playlist ids are cuids.
 */
export default async function FavoritesPage() {
  const favorites = await getFavorites();
  // The card's own covers, as Library fans them (components/library-list.tsx).
  const covers = [...new Set(favorites.flatMap((t) => trackArtUrl(t) ?? []))].slice(0, 4);
  const mid = (covers.length - 1) / 2;
  const minutes = Math.round(favorites.reduce((sum, t) => sum + t.durationSeconds, 0) / 60);

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      {/* The Library card, opened (the owner's pick, 1 of
          mockups/favorites-requests/fav-board.png, Dec 14 2026): the same
          night card and fanned covers the tap came from, a little taller,
          in place of a green square with a heart that belonged to no other
          screen. Play is the reciter page's round one, at the right. */}
      <header className="relative h-[196px] overflow-hidden rounded-[22px] border border-[#1c2b3a] bg-[linear-gradient(180deg,#0c1e33_0%,#0a1524_100%)]">
        <div
          aria-hidden
          className="absolute inset-y-0 right-0 flex w-[62%] items-center justify-end pr-3 [mask-image:linear-gradient(to_right,transparent,black_35%)]"
        >
          {covers.map((src, i) => (
            <img
              key={src}
              src={pictureSrc(src)}
              alt=""
              className="h-[124px] w-[124px] rounded-xl object-cover shadow-[0_8px_18px_rgba(0,0,0,0.5)]"
              style={{ marginLeft: i === 0 ? 0 : -78, zIndex: i, transform: `rotate(${(i - mid) * 4}deg)` }}
            />
          ))}
        </div>
        <div className="absolute bottom-4 left-4">
          <Heart size={22} fill="currentColor" aria-hidden className="mb-2 text-accent" />
          <h1 className="text-[26px] font-extrabold tracking-tight">Favorites</h1>
          {/* Empty, the list below says so; twice read as a mistake. */}
          {favorites.length > 0 && (
            <p className="text-[13.5px] text-[#c0c9d3] tabular-nums">
              {favorites.length} {favorites.length === 1 ? "recitation" : "recitations"}
            </p>
          )}
        </div>
      </header>

      {favorites.length > 0 && (
        <div className="mt-3 mb-2 flex items-center justify-between">
          <p className="text-[13.5px] text-muted tabular-nums">{listenTime(minutes)}</p>
          <div className="flex items-center gap-2">
            <ShuffleButton tracks={favorites} quiet />
            <PlayAllButton tracks={favorites} round />
          </div>
        </div>
      )}

      <TrackList
        tracks={favorites}
        showReciter
        // The heart is inside each recitation's ⋮ now; this still said to
        // tap one on the row, where there is none.
        emptyMessage="Nothing yet. Add from ⋮ on any recitation."
      />
    </div>
  );
}
