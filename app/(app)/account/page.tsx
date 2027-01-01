import { ChevronRight, Settings } from "lucide-react";
import { listenTime } from "@/lib/listen-time";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import AvatarPicker from "@/components/avatar-picker";
import ProfileSky from "@/components/profile-sky";
import ProfileColour from "@/components/profile-colour";
import { ListeningCard } from "@/components/account-client";
import { identityFor } from "@/lib/account-identity";
import { currentProfile } from "@/lib/account";
import { getAccountStreak, getPlayedTodayCount } from "@/lib/queries";
import { countFriends } from "@/lib/friends";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Layl" };

/**
 * The account as a listening profile: who you are under a night sky, what
 * you have listened, and this month's days, with History a heading that links and
 * Settings the gear at the top right. The owner's picks of Dec 5 2026, one
 * per part from mockups/profile/ (header 2, numbers 2, below 2).
 *
 * **Nothing here repeats Home.** Until Dec 5 it carried Home's Most listened
 * this month, On repeat and Recently played again ("don't want too much
 * repeat"); Home's See all buttons open sheets over Home since Dec 4, so
 * nothing lands here any more. Before that, Nov 2026, it also held
 * Favorites and Playlists (Library's), and before that a centred "Test
 * account" over three tiles and a column of settings, now /account/settings.
 * A juz/ayat count was offered and turned down.
 *
 * **Every figure is real, and the signed-in account's own**: ListenDay for
 * the totals and the streak, keyed by account, so a tester sees their
 * listening and never the owner's.
 */
export default async function AccountPage() {
  const { role, accountId, name } = await currentProfile();
  const [totals, daysListened, streak, playedToday, friends] = await Promise.all([
    prisma.listenDay.aggregate({
      where: { accountId },
      _sum: { secondsListened: true, playCount: true },
    }),
    prisma.listenDay.count({ where: { accountId, secondsListened: { gt: 0 } } }),
    getAccountStreak(),
    getPlayedTodayCount(),
    countFriends(accountId),
  ]);
  const who = identityFor(role, name);
  const seconds = totals._sum.secondsListened ?? 0;
  const plays = totals._sum.playCount ?? 0;

  return (
    <ProfileColour className="page-push relative mx-auto max-w-2xl px-4 pb-10 md:px-8">
      <ProfileSky />
      <header className="profile-ease relative pt-1 md:pt-10">
        <div className="flex items-center justify-between">
          <BackButton fallback="/" />
          {/* Settings is what this screen is opened for, so it is one tap
              from the top, where Spotify and Instagram keep it (the owner's
              pick, H, Nov 23 2026). */}
          <PrefetchLink
            href="/account/settings"
            aria-label="Settings"
            className="-mr-1 flex size-11 items-center justify-center rounded-full bg-text/10 transition active:scale-95"
          >
            <Settings size={21} />
          </PrefetchLink>
        </div>
        <div className="mt-1 flex flex-col items-center text-center">
          {/* The picture is the moon in the sky: a soft halo of its own
              colour (components/profile-colour.tsx). It is
              also the way to change it (components/avatar-picker.tsx). */}
          <div className="profile-halo relative rounded-full shadow-[0_0_0_10px_color-mix(in_srgb,var(--color-accent)_6%,transparent),0_0_60px_10px_color-mix(in_srgb,var(--color-accent)_18%,transparent)]">
            <AvatarPicker size={104} />
          </div>
          <h1 className="mt-4 max-w-full truncate text-[30px] leading-tight font-extrabold tracking-[-0.03em]">
            {who.name}
          </h1>
          {/* Friends, where "Since Aug 2026" was (the owner's pick 3 of
              mockups/friends/board-row.png, Dec 21 2026: "it kind of
              emulates followers"), over a row of its own under the numbers.
              A 44px target round a small line. With none yet it is still
              the way to the friend link, and says so. */}
          <PrefetchLink
            href="/account/friends"
            className="-mb-3 flex min-h-11 items-center gap-1 px-4 text-sm text-text/80 transition active:opacity-60"
          >
            {friends > 0 ? (
              <span>
                <b className="font-semibold text-text tabular-nums">{friends}</b> {friends === 1 ? "friend" : "friends"}
              </span>
            ) : (
              <span>Add friends</span>
            )}
            <ChevronRight size={15} className="opacity-60" />
          </PrefetchLink>
        </div>
      </header>

      <div className="profile-ease relative mt-14 [--profile-delay:160ms]">
        <ListeningCard
          listened={formatListened(seconds)}
          plays={plays}
          daysListened={daysListened}
          initial={streak}
        />
        {/* History as a heading that is itself the link, under a hairline:
            the grey bar with a clock icon read as a settings row (the
            owner's pick, 2 of mockups/profile/board-history-row-2.png, Dec 6
            2026, over a pill like Home's Resume and a green-lit card). The
            count is what the screen's Today holds; none today, no count. */}
        <PrefetchLink
          href="/account/history"
          className="mt-7 flex min-h-[60px] items-center justify-between border-t border-border transition active:opacity-60"
        >
          <span className="text-lg font-bold tracking-tight">History</span>
          <span className="-mr-1 flex items-center gap-1 text-sm text-muted">
            {playedToday ? (
              <span>
                <b className="font-semibold text-text tabular-nums">{playedToday}</b> today
              </span>
            ) : null}
            <ChevronRight size={18} />
          </span>
        </PrefetchLink>
      </div>
    </ProfileColour>
  );
}

/** "45 min", "5 h 26 min", "37 h 12 min" (lib/listen-time.ts). */
function formatListened(seconds: number): string {
  return listenTime(Math.floor(seconds / 60));
}
