import PrefetchLink from "@/components/prefetch-link";
import AccountAvatar from "@/components/account-avatar";
import { History, Sparkles } from "lucide-react";
import ReciterList from "@/components/reciter-list";
import TrackList from "@/components/track-list";
import HomeShortcuts from "@/components/home-shortcuts";
import StreakCard from "@/components/streak-card";
import ShuffleLibraryButton from "@/components/shuffle-library-button";
import SuggestionBox from "@/components/suggestion-sheet";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";
import { shuffled } from "@/lib/shuffle";
import { getHomeShortcuts, getHomeStreak, getRecentTracks, getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** What Recently added shows, after what the grid already holds is taken out. */
const RECENT_SHOWN = 4;
const FEATURED_SHOWN = 6;

export default async function HomePage() {
  const [reciters, shortcuts, newest, streak] = await Promise.all([
    getReciters({ withRecitations: true }),
    // The signed-in account's own (TrackState), tester or owner.
    getHomeShortcuts(8),
    // Over-fetched so that taking out what the grid holds still leaves four:
    // the owner plays what they've just imported, so the newest were the
    // same recitations as the rows above them.
    getRecentTracks(12),
    getHomeStreak(),
  ]);

  // Each recitation once on this screen. The grid is the better home for
  // anything in both — it carries the progress and the playing state — so
  // Recently added keeps only what hasn't been played into it yet, which
  // for the owner is exactly the import they came looking for.
  const inGrid = new Set(shortcuts.map((t) => t.id));
  const recent = newest.filter((t) => !inGrid.has(t.id)).slice(0, RECENT_SHOWN);

  // Random, and away from whoever the grid already shows: ranking by track
  // count used to decide this instead, but a stable sort of an
  // alphabetically-ordered list means ties resolve the same way every time —
  // in practice, the same six reciters with a full 114 forever. That's an
  // accident of ordering wearing "Featured" as a label, and it can't do this
  // section's job of turning up someone worth exploring. Until Nov 2026 it
  // stepped around "Most listened this month" instead; that list is the
  // account screen's "Top reciters this month" and lives there now, the way
  // Spotify keeps your top artists on your profile and not on Home. Topped
  // up from the rest when the grid covers nearly everyone.
  const playedHere = new Set(shortcuts.map((t) => t.reciterId));
  const [fresh, played] = [
    shuffled(reciters.filter((r) => !playedHere.has(r.id))),
    shuffled(reciters.filter((r) => playedHere.has(r.id))),
  ];
  const featured = [...fresh, ...played].slice(0, FEATURED_SHOWN);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      {/*
        No visible app name. On a phone this is opened from a home-screen icon
        that already says Layl, so a 3xl wordmark spent the top of the screen
        restating where you are — Spotify's home doesn't title itself either.
        The reciter count that sat here went too (Nov 2026): it was the first
        thing read, cut off at "lib…" on a phone, and a figure the owner
        already knows. What's left is the account, the streak, and Shuffle as
        an icon, so the grid below is what the eye lands on.
      */}
      <header className="mb-6 flex items-center gap-3">
        <h1 className="sr-only">Layl</h1>
        {/* The account, top left, where Spotify's Home has it. */}
        <AccountAvatar />
        {/* The name, small, where Spotify keeps its logo: spaced green
            capitals, the same as on the sign-in screen. */}
        <p aria-hidden className="min-w-0 flex-1 text-center text-[15px] font-bold tracking-[0.25em] text-accent">
          LAYL
        </p>
        <ShuffleLibraryButton />
      </header>

      {/* The streak as a moon that fills in — see components/streak-card.tsx.
          Above the grid because it changes every day you listen and is the
          one thing here that is about you, not the library. */}
      <div className="mb-7">
        <StreakCard initial={streak} />
      </div>

      {/*
        One grid where three sections were: what you're partway through and
        what you play most, each once — see components/home-shortcuts.tsx.
        No heading, as Spotify's has none: it is the first thing under the
        streak and needs no introduction.

        Favorites is deliberately not here. It lives in the library beside the
        playlists, which is where a collection you built belongs — repeating a
        slice of it on home only grew less useful as it filled up.
      */}
      {shortcuts.length > 0 && (
        <section className="mb-8 md:mb-10">
          <h2 className="sr-only">Jump back in</h2>
          <HomeShortcuts tracks={shortcuts} />
        </section>
      )}

      {/* Above Featured, not buried under it: something just imported is
          looked for immediately, and the Add form's "view recitation" link
          only covers the import you're still standing in front of. Once it's
          played it moves up into the grid rather than showing in both. */}
      {recent.length > 0 && (
        <section className="mb-8 md:mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <History size={18} className="text-accent" />
            Recently added
          </h2>
          <TrackList tracks={recent} showReciter showNumber={false} />
        </section>
      )}

      {/* Discovery, so last: the only section here not driven by something
          you already did. Capped at six, so home doesn't grow with the
          library; the full list is /reciters. Reshuffles whenever the page
          re-renders — a cold open, or staleTimes.dynamic expiring — not on
          every navigation, since the segment cache above is what stops that. */}
      {featured.length > 0 && (
        <section className="mb-8 md:mb-10">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles size={18} className="text-accent" />
              Featured reciters
            </h2>
            {/* Padded out to a 48px target; the text alone was ~20px tall. */}
            <PrefetchLink
              href="/reciters"
              className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
            >
              See all →
            </PrefetchLink>
          </div>
          <ReciterList reciters={featured} variant="card" />
        </section>
      )}

      {/* Last thing on the page and styled like a footnote, because it's the
          one control here that isn't about listening. Below the fold by
          design: you reach it when you've come looking for it.

          Off at the moment — see SUGGESTIONS_ENABLED. The border goes with it
          rather than staying as a rule under nothing. */}
      {SUGGESTIONS_ENABLED && (
        <footer className="mt-2 border-t border-border pt-4">
          <SuggestionBox />
        </footer>
      )}
    </div>
  );
}
