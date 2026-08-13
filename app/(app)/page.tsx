import Link from "next/link";
import { Clock, Headphones, Heart, History, Sparkles } from "lucide-react";
import ReciterList from "@/components/reciter-list";
import MostListenedReciters from "@/components/most-listened-reciters";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ContinueListening from "@/components/continue-listening";
import ListeningStats from "@/components/listening-stats";
import {
  getContinueListening,
  getFavorites,
  getMostListenedReciters,
  getRecentTracks,
  getReciters,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [reciters, favorites, recent, continueListening, mostListened] = await Promise.all([
    getReciters(),
    getFavorites(),
    // Deliberately few: this used to dominate the page.
    getRecentTracks(4),
    getContinueListening(6),
    getMostListenedReciters(4),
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
        Ordered by how ready each section is to be acted on, most-ready first:
        resume, then what you chose to keep, then what you actually play, then
        what just arrived, and discovery last.

        Featured used to sit second, on the reasoning that a newcomer with
        nothing to resume needs faces to tap. That reasoning has expired —
        this is a single-admin library with a full shelf and a year of plays
        behind it, so every personal section above renders, and the one thing
        home never was is a stranger's first screen.
      */}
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
              href="/library/favorites"
              className="mt-2 inline-block px-2 text-sm text-muted hover:text-text"
            >
              See all {favorites.length} →
            </Link>
          )}
        </section>
      )}

      {/*
        Personal listening ranking, separate from Featured below it: this one
        answers "who do I actually listen to", Featured answers "who has a
        full library worth exploring". Hidden until there's a month of plays
        behind it rather than padded out with zero-minute reciters.
      */}
      {mostListened.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Headphones size={18} className="text-accent" />
            Most listened this month
          </h2>
          <MostListenedReciters reciters={mostListened} />
        </section>
      )}

      {/* Above Featured, not buried under it: something just imported is
          looked for immediately, and the Add form's "view recitation" link
          only covers the import you're still standing in front of. */}
      {recent.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium tracking-wide text-muted uppercase">
            <History size={15} />
            Recently added
          </h2>
          <TrackList tracks={recent} showReciter />
        </section>
      )}

      {/* Discovery, so last: the only section here not driven by something
          you already did. Capped at six, so home doesn't grow with the
          library; the full list is /reciters. */}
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
    </div>
  );
}
