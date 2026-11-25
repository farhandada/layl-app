import PrefetchLink from "@/components/prefetch-link";
import AccountAvatar from "@/components/account-avatar";
import FeedbackButton from "@/components/feedback-button";
import FirstOpen from "@/components/first-open";
import { Clock, Headphones, History, Repeat, TrendingUp } from "lucide-react";
import OnRepeat from "@/components/on-repeat";
import ReciterList from "@/components/reciter-list";
import MostListenedReciters from "@/components/most-listened-reciters";
import TrackList from "@/components/track-list";
import ContinueListening from "@/components/continue-listening";
import KahfCard from "@/components/kahf-card";
import StreakCard from "@/components/streak-card";
import CircleRows from "@/components/circle-rows";
import WelcomeCard from "@/components/welcome-card";
import SuggestionBox from "@/components/suggestion-sheet";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";
import { getRole } from "@/lib/session-role";
import { currentInviteCode, currentProfile } from "@/lib/account";
import {
  getContinueListening,
  getHasNeverListened,
  getMostListenedReciters,
  getMostPlayedTracks,
  getHomeStreak,
  getPopularReciters,
  getPopularTracks,
  getWelcomeTracks,
  getRecentTracks,
  getKahfCard,
  getHomeCircles,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ at?: string; welcomed?: string }>;
}) {
  // `?at=thu-21` stands in for the phone's clock in development only, so the
  // Al-Kahf card can be checked on any day (getKahfCard ignores it in
  // production).
  const { at, welcomed } = await searchParams;
  const tester = (await getRole()) !== "admin";
  // The reciters first-open offers to follow, fetched only for the one Home
  // that will show it: a tester with no picture yet (components/first-open.tsx).
  const firstOpen = tester && (await currentProfile()).avatar === null;
  const [firstOpenReciters, firstOpenCode] = firstOpen
    ? await Promise.all([getPopularReciters(12), currentInviteCode()])
    : [[], null];
  const [recent, continueListening, mostListened, onRepeat, streak, kahf, popular, popularTracks, neverListened, welcomeTracks, circles] = await Promise.all([
    // Deliberately few: this used to dominate the page.
    getRecentTracks(4),
    // The signed-in account's own (TrackState), tester or owner.
    getContinueListening(6),
    getMostListenedReciters(4),
    // Six: three rows of the grid, enough for "the usual" without becoming
    // a second library on Home.
    getMostPlayedTracks(6),
    getHomeStreak(),
    getKahfCard(at),
    getPopularReciters(6),
    // Only shown while this account has nothing of its own; see below.
    getPopularTracks(6),
    getHasNeverListened(),
    // The welcome card's, led by the reciters first-open had them pick.
    getWelcomeTracks(6),
    // Circles the account is in, with where it stands today (lib/circles.ts).
    getHomeCircles(),
  ]);
  // A Home with nothing of the account's own — a new tester — leads with what
  // everyone plays most, instead of opening on the streak and lists further
  // down. Gone once Pick up or On repeat has something to show.
  const isNew = continueListening.length === 0 && onRepeat.length < 2;

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      {/*
        No visible app name. On a phone this is opened from a home-screen icon
        that already says Layl, so a 3xl wordmark spent the top of the screen
        restating where you are — Spotify's home doesn't title itself either.
        The reciter count that sat here went too (Nov 2026): it was the first
        thing read, cut off at "lib…" on a phone, and a figure the owner
        already knows. Shuffle-the-whole-library went too (the owner's pick,
        Nov 2026): Spotify's Home has none, and shuffle lives on a reciter,
        surah or playlist. What's left is the account and the name, so the
        resume card below is what the eye lands on.
      */}
      {/* A new tester's welcome, tour, picture and reciters, once (components/first-open.tsx). */}
      {tester && (
        <FirstOpen
          welcomed={welcomed === "1"}
          code={firstOpenCode}
          reciters={firstOpenReciters.map(({ id, name, photoUrl, trackCount }) => ({ id, name, photoUrl, trackCount }))}
        />
      )}
      <header className="relative mb-6 flex h-12 items-center gap-3">
        <h1 className="sr-only">Layl</h1>
        {/* The account, top left, where Spotify's Home has it. */}
        <AccountAvatar />
        {/* The name, small, where Spotify keeps its logo: spaced green
            capitals, the same as on the sign-in screen. The owner's only: a
            tester's Home carries "Request a reciter" and "Feedback" there,
            and at 375pt the two fit beside the picture with 5px to spare and
            not at all beside the name too (measured Nov 22 2026). A spacer
            keeps the buttons on the right. */}
        {tester ? (
          <span aria-hidden className="min-w-0 flex-1" />
        ) : (
          <p aria-hidden className="min-w-0 flex-1 text-center text-[15px] font-bold tracking-[0.25em] text-accent">
            LAYL
          </p>
        )}
        {tester ? (
          // Request a reciter and Feedback (components/feedback-button.tsx).
          <FeedbackButton />
        ) : (
          // As wide as the picture opposite, so the name stays centred. The
          // header keeps the 48px the Shuffle button gave it, which the
          // loading skeleton and the launch screen are drawn to.
          <span aria-hidden className="w-8 shrink-0" />
        )}
      </header>

      {/* A brand-new account's one card: play something, start the streak
          (components/welcome-card.tsx). Above the streak because the streak
          is still empty and this is how it stops being. */}
      {neverListened && welcomeTracks.length > 0 && (
        <div className="mb-7">
          <WelcomeCard tracks={welcomeTracks} />
        </div>
      )}

      {/* The streak as a moon that fills in — see components/streak-card.tsx.
          Above "pick up where you left off" because it changes every day you
          listen and is the one thing here that is about you, not the library. */}
      <div className="mb-7">
        <StreakCard initial={streak} />
        {/* Circles: private boards of friends' minutes today. Under the
            streak because it is the same day's listening, seen together. */}
        <div className="mt-2">
          <CircleRows circles={circles} />
        </div>
      </div>

      {/* Al-Kahf from Thursday evening through Friday, until it has been
          heard (lib/home-shelves.ts, getKahfCard). Straight under the streak:
          it is about today, as the streak is. */}
      {kahf && (
        <div className="mb-7">
          <KahfCard track={kahf} />
        </div>
      )}

      {isNew && popularTracks.length >= 2 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading icon={<TrendingUp size={18} className="text-accent" />}>Popular recitations</SectionHeading>
          <OnRepeat tracks={popularTracks} />
        </section>
      )}

      {continueListening.length > 0 && (
        <section className="mb-8 md:mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold tracking-tight">
            <Clock size={18} className="text-accent" />
            Pick up where you left off
          </h2>
          <ContinueListening tracks={continueListening} />
        </section>
      )}

      {onRepeat.length >= 2 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading icon={<Repeat size={18} className="text-accent" />} seeAll="/account#most-played">
            On repeat
          </SectionHeading>
          <OnRepeat tracks={onRepeat} />
        </section>
      )}

      {/*
        Ordered by how ready each section is to be acted on, most-ready first:
        resume, then who you actually play, then what just arrived, and
        discovery last.

        Favorites is deliberately not here. It lives in the library beside the
        playlists, which is where a collection you built belongs — repeating a
        slice of it on home only grew less useful as it filled up, and the six
        it could show stopped being the six you wanted.

        The reciter shelves used to sit second, on the reasoning that a
        newcomer with nothing to resume needs faces to tap. That reasoning
        has expired — a library with a full shelf and a year of plays behind
        it renders every personal section above.

        Most listened answers "who do I actually listen to"; Popular and
        Discover below answer "who else is in the library". Most listened
        shows only reciters actually played this month, and is hidden when
        there are none, rather than padded out with zero-minute reciters.
      */}
      {mostListened.length > 0 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading icon={<Headphones size={18} className="text-accent" />} seeAll="/account#top-reciters">
            Most listened this month
          </SectionHeading>
          <MostListenedReciters reciters={mostListened} />
        </section>
      )}

      {/* Above the reciter shelves, not buried under them: something just imported is
          looked for immediately, and the Add form's "view recitation" link
          only covers the import you're still standing in front of. */}
      {recent.length > 0 && (
        <section className="mb-8 md:mb-10">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold tracking-tight">
            <History size={18} className="text-accent" />
            Recently added
          </h2>
          <TrackList tracks={recent} showReciter showNumber={false} />
        </section>
      )}

      {/* Reciters last: the only sections here not driven by something you
          did yourself. Popular in Layl is everyone's plays — the owner's and
          the testers'; the full list is /reciters. A Discover row sat under it
          until Nov 2026; Discover is the middle tab now, and by the owner's
          pick it is not on Home as well. */}
      {popular.length > 0 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading icon={<TrendingUp size={18} className="text-accent" />} seeAll="/reciters">
            Popular in Layl
          </SectionHeading>
          <ReciterList reciters={popular} variant="card" />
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

/**
 * A section's title, with "See all" where the whole list lives somewhere
 * else. On repeat and Most listened are short previews of the account
 * screen's Most played and Top reciters (the owner's pick, Nov 2026): one
 * list, kept whole in one place, the way an app previews a shelf and opens
 * the rest behind "See all", rather than the same list drawn in full twice.
 */
function SectionHeading({
  icon,
  seeAll,
  children,
}: {
  icon: React.ReactNode;
  seeAll?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
        {icon}
        {children}
      </h2>
      {seeAll && (
        // Padded out to a 48px target; the text alone was ~20px tall.
        <PrefetchLink
          href={seeAll}
          className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
        >
          See all
        </PrefetchLink>
      )}
    </div>
  );
}
