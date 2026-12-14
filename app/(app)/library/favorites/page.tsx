import BackButton from "@/components/back-button";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { getFavorites } from "@/lib/queries";
import FavoritesNight, { favoriteCovers, NIGHT_CARD } from "@/components/favorites-night";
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
  const minutes = Math.round(favorites.reduce((sum, t) => sum + t.durationSeconds, 0) / 60);

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      {/* The Library card, opened (the owner's pick, 1 of
          mockups/favorites-requests/fav-board.png, Dec 14 2026): the same
          night card and fanned covers the tap came from, a little taller,
          in place of a green square with a heart that belonged to no other
          screen. Play is the reciter page's round one, at the right. */}
      <header className={`h-[196px] ${NIGHT_CARD}`}>
        <FavoritesNight
          tall
          heading
          covers={favoriteCovers(favorites)}
          // Empty, the list below says so; twice read as a mistake.
          line={favorites.length > 0 && `${favorites.length} ${favorites.length === 1 ? "recitation" : "recitations"}`}
        />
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
