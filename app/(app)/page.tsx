import Link from "next/link";
import { Clock, Heart, History, Sparkles } from "lucide-react";
import ReciterGrid from "@/components/reciter-grid";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ContinueListening from "@/components/continue-listening";
import ListeningStats from "@/components/listening-stats";
import {
  getContinueListening,
  getFavorites,
  getRecentTracks,
  getReciters,
  getTopReciters,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [reciters, favorites, recent, continueListening, topReciters] =
    await Promise.all([
      getReciters(),
      getFavorites(),
      // Deliberately few: this used to dominate the page.
      getRecentTracks(4),
      getContinueListening(6),
      getTopReciters(6),
    ]);

  // Nothing to recommend from until something has actually been played, so
  // both sections simply don't render on a fresh library.
  const hasHistory = continueListening.length > 0 || topReciters.length > 0;

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 md:px-8 md:pt-10">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Recitations</h1>
        <p className="mt-1 text-sm text-muted">
          {reciters.length} {reciters.length === 1 ? "reciter" : "reciters"} in your
          library
        </p>
        <ListeningStats />
      </header>

      {continueListening.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Clock size={18} className="text-accent" />
            Pick up where you left off
          </h2>
          <ContinueListening tracks={continueListening} />
        </section>
      )}

      {favorites.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Heart size={18} className="text-accent" fill="currentColor" />
              Favorites
            </h2>
            <PlayAllButton tracks={favorites} />
          </div>
          <TrackList tracks={favorites.slice(0, 6)} showReciter />
          {favorites.length > 6 && (
            <Link
              href="/library"
              className="mt-2 inline-block px-2 text-sm text-muted hover:text-text"
            >
              See all {favorites.length} →
            </Link>
          )}
        </section>
      )}

      {topReciters.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
            <Sparkles size={18} className="text-accent" />
            Reciters you listen to most
          </h2>
          <p className="mb-4 text-xs text-muted">
            Ranked by how often you&apos;ve played them.
          </p>
          <ReciterGrid reciters={topReciters} />
        </section>
      )}

      {recent.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium tracking-wide text-muted uppercase">
            <History size={15} />
            Recently added
          </h2>
          <TrackList tracks={recent} showReciter />
        </section>
      )}

      <section>
        <h2 className="mb-4 text-lg font-semibold">
          {hasHistory ? "All reciters" : "Reciters"}
        </h2>
        <ReciterGrid reciters={reciters} />
      </section>
    </div>
  );
}
