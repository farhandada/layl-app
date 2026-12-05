import { ChevronRight, History, Settings } from "lucide-react";
import { listenTime } from "@/lib/listen-time";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import AvatarPicker from "@/components/avatar-picker";
import ProfileSky from "@/components/profile-sky";
import { ListeningCard } from "@/components/account-client";
import { identityFor } from "@/lib/account-identity";
import { currentProfile } from "@/lib/account";
import { getAccountStreak } from "@/lib/queries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Layl" };

/**
 * The account as a listening profile: who you are under a night sky, what
 * you have listened, and this month's days, with History behind one row and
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
  const [totals, daysListened, firstDay, streak] = await Promise.all([
    prisma.listenDay.aggregate({
      where: { accountId },
      _sum: { secondsListened: true, playCount: true },
    }),
    prisma.listenDay.count({ where: { accountId, secondsListened: { gt: 0 } } }),
    prisma.listenDay.findFirst({
      where: { accountId },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
    getAccountStreak(),
  ]);
  const who = identityFor(role, name);
  const seconds = totals._sum.secondsListened ?? 0;
  const plays = totals._sum.playCount ?? 0;

  return (
    <div data-page className="page-push relative mx-auto max-w-2xl px-4 pb-10 md:px-8">
      <ProfileSky />
      <header className="relative pt-1 md:pt-10">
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
          {/* The picture is the moon in the sky: a soft green halo. It is
              also the way to change it (components/avatar-picker.tsx). */}
          <div className="rounded-full shadow-[0_0_0_10px_rgb(52_211_153/0.06),0_0_60px_10px_rgb(52_211_153/0.18)]">
            <AvatarPicker size={104} />
          </div>
          <h1 className="mt-4 max-w-full truncate text-[30px] leading-tight font-extrabold tracking-[-0.03em]">
            {who.name}
          </h1>
          {firstDay && <p className="mt-0.5 text-[13px] text-text/70">Since {formatMonth(firstDay.date)}</p>}
        </div>
      </header>

      <div className="relative mt-14">
        <ListeningCard
          listened={formatListened(seconds)}
          plays={plays}
          daysListened={daysListened}
          initial={streak}
        />
        <PrefetchLink
          href="/account/history"
          className="mt-4 flex min-h-[52px] items-center gap-3 rounded-2xl bg-surface px-3.5 transition active:bg-surface-2/60"
        >
          <History size={22} strokeWidth={1.8} className="text-muted" />
          <span className="flex-1 text-base">History</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
      </div>
    </div>
  );
}

/** "45 min", "5 h 26 min", "37 h" (lib/listen-time.ts). */
function formatListened(seconds: number): string {
  return listenTime(Math.floor(seconds / 60));
}

/**
 * A ListenDay key (the phone's own YYYY-MM-DD) as "Aug 2026". Read as a
 * calendar date, not an instant, so no timezone can move it.
 */
function formatMonth(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}
