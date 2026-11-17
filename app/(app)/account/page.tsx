import { ChevronRight, Heart, ListMusic, Settings } from "lucide-react";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import ReciterCircles from "@/components/reciter-circles";
import TrackList from "@/components/track-list";
import { AccountPicture } from "@/components/account-avatar";
import { StreakFigure } from "@/components/account-client";
import { ACCOUNT_IDENTITY } from "@/lib/account-identity";
import { getRole } from "@/lib/session-role";
import {
  getMostListenedReciters,
  getMostPlayedTracks,
  getPlaylists,
  getRecentlyPlayedReciters,
} from "@/lib/queries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Layl" };

/**
 * The account as a listening profile, after Spotify's: who you are, then top
 * reciters this month, what you play most, who you played last — then a row
 * each for Favorites, Playlists and Settings. Until Nov 2026 it was a centred
 * "Test account" over three figure tiles and a column of settings, which is
 * all now on /account/settings.
 *
 * **Every figure is real**: ListenDay for the totals, ReciterListenDay for
 * the month, Track.playCount and lastPlayedAt for the lists. The name is a
 * property of the sign-in (lib/account-identity.ts), since there are two
 * passwords and no users. Play history is global, so a tester sees the
 * owner's listening here — the same as Home already shows them.
 *
 * Laid out the way Spotify's profile is, not drawn the way it is: no colour
 * lifted from a photo, just the app's own green fading into the page.
 */
export default async function AccountPage() {
  const role = await getRole();
  const isOwner = role === "admin";
  // Each sign-in's own days: a tester's header showed the owner's plays and
  // hours beside the tester's own streak, under the tester's name.
  const [totals, firstDay, favorites, playlists, topReciters, mostPlayed, recent] =
    await Promise.all([
      isOwner
        ? prisma.listenDay.aggregate({ _sum: { secondsListened: true, playCount: true } })
        : prisma.testerListenDay.aggregate({ _sum: { secondsListened: true, playCount: true } }),
      isOwner
        ? prisma.listenDay.findFirst({ orderBy: { date: "asc" }, select: { date: true } })
        : prisma.testerListenDay.findFirst({ orderBy: { date: "asc" }, select: { date: true } }),
      prisma.favorite.count({ where: { track: { publishedAt: { not: null } } } }),
      getPlaylists(),
      // The lists below are the owner's listening (play counts and reciter
      // tallies aren't kept per tester), so a tester isn't shown them as theirs.
      isOwner ? getMostListenedReciters(10) : [],
      isOwner ? getMostPlayedTracks(5) : [],
      isOwner ? getRecentlyPlayedReciters(8) : [],
    ]);
  const who = ACCOUNT_IDENTITY[role];
  const seconds = totals._sum.secondsListened ?? 0;
  const plays = totals._sum.playCount ?? 0;

  const row =
    "flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition hover:bg-surface-2/40";

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 md:px-8">
      {/* Full-bleed: the green runs edge to edge and fades into the page. */}
      <header className="-mx-4 bg-linear-to-b from-accent-soft via-accent-soft/45 to-transparent px-4 pt-1 pb-6 md:-mx-8 md:px-8 md:pt-10">
        <BackButton fallback="/" />
        <div className="mt-3 flex items-end gap-4">
          <AccountPicture size={112} role={role} />
          <div className="min-w-0 pb-1">
            <h1 className="truncate text-[40px] leading-none font-black tracking-[-0.045em]">
              {who.name}
            </h1>
            <p className="mt-2 text-[13px] text-text/75">
              <b className="font-semibold text-text tabular-nums">{plays.toLocaleString("en-GB")}</b>{" "}
              {plays === 1 ? "play" : "plays"} ·{" "}
              <b className="font-semibold text-text">{formatListened(seconds)}</b> listened ·{" "}
              <b className="font-semibold text-text tabular-nums">
                <StreakFigure />
              </b>
              -day streak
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
        <Block title="Top reciters this month" sub="By minutes listened">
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
          title="Most played"
          sub={firstDay ? `Since ${formatDay(firstDay.date)}` : undefined}
        >
          {/* No number column: in this list it would be surah numbers (2, 6, 1, 1)
              beside a ranking, which read as a broken order. */}
          <TrackList tracks={mostPlayed} showReciter showNumber={false} />
        </Block>
      )}

      {recent.length > 0 && (
        <Block title="Recently played reciters">
          <ReciterCircles
            reciters={recent.map((r) => ({
              id: r.id,
              name: r.name,
              photoUrl: r.photoUrl,
              caption: r.surahs.slice(0, 2).join(", "),
            }))}
          />
        </Block>
      )}

      {plays === 0 && (
        <p className="my-10 text-center text-sm text-muted">
          Nothing played yet. What you listen to will show up here.
        </p>
      )}

      <div className="mt-8 mb-10 divide-y divide-border/60 border-y border-border/60">
        <PrefetchLink href="/library/favorites" className={row}>
          <Heart size={18} className="text-muted" />
          <span className="flex-1 text-sm">Favorites</span>
          <span className="text-xs text-muted">{favorites}</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
        <PrefetchLink href="/library" className={row}>
          <ListMusic size={18} className="text-muted" />
          <span className="flex-1 text-sm">Playlists</span>
          <span className="text-xs text-muted">{playlists.length}</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
        <PrefetchLink href="/account/settings" className={row}>
          <Settings size={18} className="text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm">Settings</span>
            <span className="block truncate text-xs text-muted">
              Account, this phone, version, log out
            </span>
          </span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
      </div>
    </div>
  );
}

function Block({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-7">
      <h2 className="text-xl font-extrabold tracking-tight">{title}</h2>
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
