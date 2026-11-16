import BackButton from "@/components/back-button";
import { Heart } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { getFavorites } from "@/lib/queries";
import { getRole } from "@/lib/session-role";

export const dynamic = "force-dynamic";
export const metadata = { title: "Favorites · Layl" };

/**
 * Favorites as a destination of its own, laid out like a playlist.
 *
 * A static segment, so it resolves ahead of /library/[id] — no playlist can
 * take this path, since playlist ids are cuids.
 */
export default async function FavoritesPage() {
  const [favorites, role] = await Promise.all([getFavorites(), getRole()]);

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        {/* The one tile in the app that isn't someone's photo or artwork —
            favorites belong to you rather than to a reciter, and the gradient
            is what makes the row recognisable at a glance in the list. */}
        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent-soft text-black shadow-2xl sm:h-44 sm:w-44">
          <Heart size={48} fill="currentColor" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-muted uppercase">
            Collection
          </p>
          <h1 className="mt-0.5 text-3xl font-bold tracking-tight sm:text-4xl">
            Favorites
          </h1>
          <p className="mt-2 text-sm text-muted">
            {favorites.length}{" "}
            {favorites.length === 1 ? "recitation" : "recitations"}
          </p>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <PlayAllButton tracks={favorites} />
        <ShuffleButton tracks={favorites} />
      </div>

      <TrackList
        tracks={favorites}
        showReciter
        // A listener has no heart to tap (proxy.ts), so the instruction would
        // point at a button that isn't there.
        emptyMessage={
          role === "admin"
            ? "Tap the heart on any recitation to save it here."
            : "Nothing here yet."
        }
      />
    </div>
  );
}
