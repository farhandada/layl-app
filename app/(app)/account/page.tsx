import { ChevronRight, Settings } from "lucide-react";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import ScrollToHash from "@/components/scroll-to-hash";
import ShowAll from "@/components/show-all";
import { TrackShelf } from "@/components/track-shelf";
import ReciterCircles from "@/components/reciter-circles";
import TrackList from "@/components/track-list";
import AvatarPicker from "@/components/avatar-picker";
import { StreakFigure } from "@/components/account-client";
import { identityFor } from "@/lib/account-identity";
import { currentProfile } from "@/lib/account";
import { getListeningHistory, getMostListenedReciters, getMostPlayedTracks } from "@/lib/queries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Layl" };

/**
 * The account as a listening profile, after Spotify's: who you are, then who
 * you listened to most this month and what you play most — the full lists
 * behind Home's "See all" — then Recently played as cards; Settings is the
 * gear at the top right. Favorites, Playlists and "Recently
 * played reciters" were here too until Nov 2026 and went at the owner's
 * pick: the first two are Library's, the last was Home's recents again.
 * Before that it was a centred "Test account" over three figure tiles and a
 * column of settings, which is all now on /account/settings.
 *
 * **Every figure is real, and the signed-in account's own**: ListenDay for
 * the totals, ReciterListenDay for the month, TrackState for the lists — each
 * keyed by account, so a tester sees their listening and never the owner's.
 *
 * Laid out the way Spotify's profile is, not drawn the way it is: no colour
 * lifted from a photo, just the app's own green fading into the page.
 */
/** The sections Home's "See all" links point at. */
const HOME_SEE_ALL = ["top-reciters", "most-played"];

export default async function AccountPage() {
  const { role, accountId, name } = await currentProfile();
  const [totals, firstDay, topReciters, mostPlayed, history] =
    await Promise.all([
      prisma.listenDay.aggregate({
        where: { accountId },
        _sum: { secondsListened: true, playCount: true },
      }),
      prisma.listenDay.findFirst({
        where: { accountId },
        orderBy: { date: "asc" },
        select: { date: true },
      }),
      // More than Home's previews (4 and 6), since this is where their "See
      // all" lands.
      getMostListenedReciters(10),
      getMostPlayedTracks(10),
      getListeningHistory(8),
    ]);
  const who = identityFor(role, name);
  const seconds = totals._sum.secondsListened ?? 0;
  const plays = totals._sum.playCount ?? 0;

  const recent = history.flatMap((d) => d.tracks);

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 md:px-8">
      {/* Where Home's "See all" links land. */}
      <ScrollToHash ids={HOME_SEE_ALL} />
      {/* Full-bleed: the green runs edge to edge and fades into the page. */}
      <header className="-mx-4 bg-linear-to-b from-accent-soft via-accent-soft/45 to-transparent px-4 pt-1 pb-6 md:-mx-8 md:px-8 md:pt-10">
        <div className="flex items-center justify-between">
          <BackButton fallback="/" />
          {/* Settings is what this screen is opened for, so it is one tap
              from the top, where Spotify and Instagram keep it, not under
              every list (the owner's pick, H, Nov 23 2026). */}
          <PrefetchLink
            href="/account/settings"
            aria-label="Settings"
            className="-mr-1 flex size-11 items-center justify-center rounded-full bg-text/10 transition active:scale-95"
          >
            <Settings size={21} />
          </PrefetchLink>
        </div>
        <div className="mt-3 flex items-end gap-4">
          {/* The picture is also the way to change it (components/avatar-picker.tsx). */}
          <AvatarPicker size={112} />
          <div className="min-w-0 pb-1">
            <h1 className="truncate text-[40px] leading-none font-black tracking-[-0.045em]">
              {who.name}
            </h1>
            <p className="mt-2 text-[13px] text-text/75">
              <span className="whitespace-nowrap">
                <b className="font-semibold text-text tabular-nums">{plays.toLocaleString("en-GB")}</b>{" "}
                {plays === 1 ? "play" : "plays"}
              </span>{" "}
              ·{" "}
              <span className="whitespace-nowrap">
                <b className="font-semibold text-text">{formatListened(seconds)}</b> listened
              </span>{" "}
              · <StreakFigure />
            </p>
          </div>
        </div>
        <div className="mt-4">
          <span className="rounded-full bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent">
            {who.roleLabel}
          </span>
        </div>
      </header>

      {topReciters.length > 0 && (
        <Block id="top-reciters" title="Most listened this month">
          <ReciterCircles
            reciters={topReciters.map((r) => ({
              id: r.id,
              name: r.name,
              photoUrl: r.photoUrl,
              caption: `${r.minutesListened} min`,
            }))}
          />
        </Block>
      )}

      {mostPlayed.length > 0 && (
        <Block
          id="most-played"
          title="On repeat"
          sub={firstDay ? `Since ${formatDay(firstDay.date)}` : undefined}
        >
          {/* No number column: in this list it would be surah numbers (2, 6, 1, 1)
              beside a ranking, which read as a broken order. */}
          <ShowAll count={mostPlayed.length} openOn="most-played">
            <TrackList tracks={mostPlayed} showReciter showNumber={false} />
          </ShowAll>
        </Block>
      )}

      {plays === 0 && (
        <p className="my-10 text-center text-sm text-muted">
          Nothing played yet.
        </p>
      )}

      {/* What was played last, as cards that play, rather than a row that
          only says it is there. The whole history is behind See all. */}
      {recent.length > 0 && (
        <section className="mt-8 mb-10">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold tracking-tight">Recently played</h2>
            <PrefetchLink
              href="/account/history"
              className="-mr-2 flex min-h-11 items-center gap-0.5 px-2 text-sm font-semibold text-muted"
            >
              See all
              <ChevronRight size={16} />
            </PrefetchLink>
          </div>
          <TrackShelf tracks={recent} className="mt-2" />
        </section>
      )}
    </div>
  );
}

function Block({
  id,
  title,
  sub,
  children,
}: {
  id?: string;
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    // scroll-mt clears the status-bar strip when Home's "See all" lands here.
    <section id={id} className="mt-7 scroll-mt-16">
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Whole hours once there are any, minutes before — "37h", "45 min". */
function formatListened(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes} min`;
}

/**
 * A ListenDay key (the phone's own YYYY-MM-DD), as "10 Aug". A key is read as
 * a calendar date, not an instant, so no timezone can move it.
 */
function formatDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}
