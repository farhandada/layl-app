import Link from "next/link";
import { Clock, Heart, History, Sparkles } from "lucide-react";
import ReciterList from "@/components/reciter-list";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ContinueListening from "@/components/continue-listening";
import ListeningStats from "@/components/listening-stats";
import {
  getContinueListening,
  getFavorites,
  getRecentTracks,
  getReciters,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [reciters, favorites, recent, continueListening] = await Promise.all([
    getReciters(),
    getFavorites(),
    // Deliberately few: this used to dominate the page.
    getRecentTracks(4),
    getContinueListening(6),
  ]);

  // Ranked by how much each has recorded rather than alphabetically: a reciter
  // with the full 114 is somewhere to settle into, whereas a one-off capture is
  // a dead end to land on as your first tap. Six fills two rows on a phone.
  const featured = [...reciters]
    .sort((a, b) => b.trackCount - a.trackCount)
    .slice(0, 6);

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

      {/*
        Sits directly under "pick up where you left off" so the first thing a
        newcomer meets — who has nothing to pick up — is a set of faces they can
        tap. Cards rather than a compact row for the same reason: this is the
        page's way in, not a reference list. Capped at six, so home doesn't grow
        with the library; the full list is /reciters.
      */}
      {featured.length > 0 && (
        <section className="mb-10">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles size={18} className="text-accent" />
              Featured reciters
            </h2>
            <Link
              href="/reciters"
              className="shrink-0 text-sm text-muted hover:text-text"
            >
              See all →
            </Link>
          </div>
          <p className="mb-4 text-sm text-muted">
            Tap anyone to hear what they&apos;ve recorded.
          </p>
          <ReciterList reciters={featured} variant="card" />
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

      {recent.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium tracking-wide text-muted uppercase">
            <History size={15} />
            Recently added
          </h2>
          <TrackList tracks={recent} showReciter />
        </section>
      )}
    </div>
  );
}
