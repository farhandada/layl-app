import PrefetchLink from "@/components/prefetch-link";
import { repeatTiles } from "@/lib/home-shelves";
import AccountAvatar from "@/components/account-avatar";
import FeedbackButton from "@/components/feedback-button";
import { hasFeedbackNews } from "@/lib/my-feedback";
import FirstOpen from "@/components/first-open";
import OnRepeat from "@/components/on-repeat";
import OnRepeatSeeAll from "@/components/on-repeat-sheet";
import ReciterList from "@/components/reciter-list";
import MostListenedReciters from "@/components/most-listened-reciters";
import MostListenedSeeAll, { type RankedReciter } from "@/components/most-listened-sheet";
import TrackList from "@/components/track-list";
import AlsoInProgress from "@/components/continue-listening";
import HomePlay, { PlayPill } from "@/components/home-play";
import StreakCard from "@/components/streak-card";
import CircleRows from "@/components/circle-rows";
import CircleNews from "@/components/circle-news";
import ProfileNotice from "@/components/profile-notice";
import { profileSharing } from "@/lib/friends";
import { CIRCLE_NEWS_FOR } from "@/lib/circle-news";
import RestoreNews from "@/components/restore-news";
import { winBackFrom } from "@/lib/streak";
import RequestNews, { AddedNews } from "@/components/request-news";
import { addedNews } from "@/lib/link-requests";
import { REQUEST_NEWS } from "@/lib/request-news";
import { prisma } from "@/lib/prisma";
import SuggestionBox from "@/components/suggestion-sheet";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";
import { getRole } from "@/lib/session-role";
import { currentInviteCode, currentProfile } from "@/lib/account";
import {
  getContinueListening,
  getHasNeverListened,
  getMostListenedReciters,
  getMostPlayedTracks,
  getOnRepeatTracks,
  getHomeStreak,
  getPopularReciters,
  getPopularTracks,
  getWelcomeTracks,
  getRecentTracks,
  getKahfDue,
  getHomeCircles,
  type MostListenedReciter,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

/** On repeat's grid on Home: three rows of two. */
const ON_REPEAT_TILES = 6;
/** Home's Most listened card is this many; the rest are behind its See all. */
const MOST_LISTENED_ROWS = 4;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ at?: string; welcomed?: string }>;
}) {
  // `?at=thu-21` stands in for the phone's clock in development only, so the
  // Al-Kahf line can be checked on any day (getKahfDue ignores it in
  // production).
  const { at, welcomed } = await searchParams;
  const tester = (await getRole()) !== "admin";
  // The reciters first-open offers to follow, fetched only for the one Home
  // that will show it: a tester with no picture yet (components/first-open.tsx).
  const profile = await currentProfile();
  // Something they sent was answered since they last looked: a dot on the
  // pill (lib/my-feedback.ts; the owner's pick 1 of mockups/feedback-flow).
  const feedbackNews = tester ? await hasFeedbackNews(profile.accountId).catch(() => false) : false;
  const firstOpen = tester && profile.avatar === null;
  // Told once that a circle's link brings a friend onto Layl
  // (lib/circle-news.ts), never over first-open.
  const circleNews = !firstOpen && CIRCLE_NEWS_FOR.includes(profile.accountId);
  // What they sent from Add, now on Layl (lib/request-news.ts pickAddedNews),
  // read alongside the hand-kept list's reciter; shown only if that has none.
  const sentRead = tester && !firstOpen ? addedNews(profile.accountId).catch(() => null) : null;
  // A reciter this account asked for, now on Layl (lib/request-news.ts).
  // Asked of the DB only for an account on that hand-kept list.
  const asked = firstOpen ? undefined : REQUEST_NEWS.find((r) => r.accountId === profile.accountId);
  const requestNews = asked
    ? await prisma.reciter
        .findFirst({
          where: { id: asked.reciterId, hiddenAt: null },
          // Surahs, not recitations: the line reads "N surahs", and a
          // surah heard twice (a mushaf beside a link a tester sent) is one.
          select: { id: true, name: true, honorific: true, photoUrl: true, tracks: { where: { publishedAt: { not: null } }, select: { surahNumber: true }, distinct: ["surahNumber"] } },
        })
        .then((r) => (r && r.tracks.length > 0 ? { id: r.id, name: r.name, honorific: r.honorific, photoUrl: r.photoUrl, count: r.tracks.length } : null))
        .catch(() => null)
    : null;
  const sent = requestNews ? null : await sentRead;
  // Owed the one-time word on what friends see: someone in a circle who has
  // never been told (lib/friends.ts). Never over first-open, and after any
  // other news, which the sheet itself also waits behind.
  const profileNotice = firstOpen
    ? false
    : await profileSharing(profile.accountId)
        .then((p) => p.owedNotice)
        .catch(() => false);
  // The cloud became something you win back: said once to those who had it.
  const hadClouds = !firstOpen && !!profile.createdAt && profile.createdAt.toISOString().slice(0, 10) < winBackFrom();
  const [firstOpenReciters, firstOpenCode] = firstOpen
    ? await Promise.all([getPopularReciters(12), currentInviteCode()])
    : [[], null];
  const [recent, continueListening, mostListened, onRepeat, mostPlayed, streak, kahf, popular, popularTracks, neverListened, welcomeTracks, circles, mostListenedEver] = await Promise.all([
    // Deliberately few: this used to dominate the page.
    getRecentTracks(4),
    // The signed-in account's own (TrackState), tester or owner.
    getContinueListening(6),
    // Ten: the first four are Home's card, and all ten are behind its See
    // all, which opens over Home with nothing to fetch (MOST_LISTENED_ROWS).
    getMostListenedReciters(10),
    // Ten: the first six are the grid (three rows, enough for "the usual"
    // without becoming a second library on Home), and all ten are behind its
    // See all, which opens over Home with nothing to fetch (ON_REPEAT_TILES).
    // This month's plays, topped up from lately (lib/on-repeat.ts).
    getOnRepeatTracks(10),
    // All-time: whether this account has a past at all, so a month with
    // nothing played yet is not a new account's Home.
    getMostPlayedTracks(2),
    getHomeStreak(),
    getKahfDue(at),
    getPopularReciters(6),
    // Shown while this account has nothing of its own, and what the play
    // pill starts with when there is nothing else to offer.
    getPopularTracks(6),
    getHasNeverListened(),
    // A brand-new account's first play, led by the reciters first-open had them pick.
    getWelcomeTracks(6),
    // Circles the account is in, with where it stands today (lib/circles.ts).
    getHomeCircles(),
    // The sheet's "All time", loaded with Home so the switch has no wait.
    getMostListenedReciters(10, "all"),
  ]);
  // A Home with nothing of the account's own — a new tester — leads with what
  // everyone plays most, instead of opening on the streak and lists further
  // down. Gone once Pick up or On repeat has something to show.
  const isNew = continueListening.length === 0 && mostPlayed.length < 2;
  const inProgress = continueListening.slice(1);
  // Not what the card and Also in progress already show (lib/home-shelves.ts).
  const repeats = repeatTiles(onRepeat, continueListening, ON_REPEAT_TILES);
  // What the play pill starts with when nothing is in progress.
  const startTracks =
    neverListened && welcomeTracks.length > 0
      ? welcomeTracks
      : onRepeat.length > 0
        ? onRepeat
        : mostPlayed.length > 0
          ? mostPlayed
          : popularTracks;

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
            capitals, the same as on the sign-in screen. Centred on the
            screen, not between its neighbours: a tester has Feedback at the
            right and the owner nothing, and the name stands in the same
            place for both. Everyone's since Dec 14 2026 (the owner's pick,
            Home 1 of mockups/walk-dec-14): a tester's Home had "Request a
            reciter" and Feedback here and no room for it. At 375pt the
            name ends 31px short of the pill (measured). */}
        <p aria-hidden className="pointer-events-none absolute inset-x-0 text-center text-[15px] font-bold tracking-[0.25em] text-accent">
          LAYL
        </p>
        <span aria-hidden className="min-w-0 flex-1" />
        {/* Feedback, a tester's (components/feedback-button.tsx). */}
        {tester && <FeedbackButton news={feedbackNews} />}
      </header>

      {/* The top of Home is one night card: the streak, and inside it the
          one thing to play (components/streak-card.tsx, home-play.tsx). The
          recitation you were last in; for an account with nothing in
          progress, what its picked reciters or everyone plays most; on
          Jumu'ah, one more line under it that opens Al-Kahf. Until Nov 26 2026 these
          were four cards down the screen: a welcome card, the streak line,
          an Al-Kahf card and a resume card. */}
      <div className="mb-7">
        <StreakCard
          initial={streak}
          resume={continueListening[0] ?? null}
          start={startTracks}
          play={<PlayPill resume={continueListening[0] ?? null} start={startTracks} />}
        >
          <HomePlay resume={continueListening[0] ?? null} start={startTracks} kahf={kahf} />
        </StreakCard>
        {/* Circles: private boards of friends' minutes today. Under the
            streak because it is the same day's listening, seen together. */}
        <div className="mt-2">
          <CircleRows circles={circles} />
        </div>
        {circleNews && <CircleNews circles={circles} />}
        {requestNews && <RequestNews reciter={requestNews} />}
        {sent?.kind === "reciter" && <RequestNews reciter={sent.reciter} alsoSeen={sent.trackIds} />}
        {sent?.kind === "added" && <AddedNews tracks={sent.tracks} />}
        {profileNotice && !circleNews && !requestNews && !sent && <ProfileNotice />}
        {hadClouds && !streak?.winBack && !profileNotice && !circleNews && !requestNews && !sent && <RestoreNews from={winBackFrom()} days={streak?.streakDays ?? null} />}
      </div>

      {isNew && popularTracks.length >= 2 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading>Popular recitations</SectionHeading>
          <OnRepeat tracks={popularTracks} />
        </section>
      )}

      {/* The rest of what is in progress; the first is the card's play pill. */}
      {inProgress.length > 0 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading>Also in progress</SectionHeading>
          <AlsoInProgress tracks={inProgress} />
        </section>
      )}

      {repeats.length >= 2 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading action={<OnRepeatSeeAll tracks={onRepeat} />}>On repeat</SectionHeading>
          <OnRepeat tracks={repeats} />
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
          <SectionHeading action={<MostListenedSeeAll month={mostListened.map(ranked)} allTime={mostListenedEver.map(ranked)} />}>
            Most listened this month
          </SectionHeading>
          <MostListenedReciters reciters={mostListened.slice(0, MOST_LISTENED_ROWS)} />
        </section>
      )}

      {/* Above the reciter shelves, not buried under them: something just imported is
          looked for immediately, and the Add form's "view recitation" link
          only covers the import you're still standing in front of. */}
      {recent.length > 0 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading>Recently added</SectionHeading>
          <TrackList tracks={recent} showReciter showNumber={false} roomy />
        </section>
      )}

      {/* Reciters last: the only sections here not driven by something you
          did yourself. Popular in Layl is everyone's plays — the owner's and
          the testers'; the full list is /reciters. A Discover row sat under it
          until Nov 2026; Discover is the middle tab now, and by the owner's
          pick it is not on Home as well. */}
      {popular.length > 0 && (
        <section className="mb-8 md:mb-10">
          <SectionHeading seeAll="/reciters">Popular in Layl</SectionHeading>
          <ReciterList reciters={popular} variant="faces" />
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

/** What the sheet draws of a reciter, and no more: a bio per row is not sent to the phone. */
function ranked(r: MostListenedReciter): RankedReciter {
  return { id: r.id, name: r.name, photoUrl: r.photoUrl, minutesListened: r.minutesListened };
}

/**
 * A section's title, with "See all" where the whole list lives somewhere
 * else: a section is a short preview, and the rest opens behind "See all"
 * rather than the same list drawn in full twice. On repeat's and Most
 * listened's See all are `action`, a button that opens the whole list as a
 * sheet over Home (components/on-repeat-sheet.tsx, most-listened-sheet.tsx):
 * the owner disliked being taken to the Account screen for them (Dec 4
 * 2026).
 */
function SectionHeading({
  seeAll,
  action,
  children,
}: {
  seeAll?: string;
  /** In See all's place, for one that opens something here instead of going somewhere. */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      {/* No icon: each heading had a green one until Nov 26 2026, six down
          the screen, and the owner had found the green too much. */}
      <h2 className="text-lg font-bold tracking-tight">{children}</h2>
      {action}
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
