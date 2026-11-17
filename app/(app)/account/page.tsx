import { ChevronRight, Heart, ListMusic } from "lucide-react";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import SignOutButton from "@/components/sign-out-button";
import { AccountPicture } from "@/components/account-avatar";
import { ClearSavedPages, StreakFigure } from "@/components/account-client";
import { getRole, getSessionExpiry } from "@/lib/session-role";
import { getPlaylists } from "@/lib/queries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Layl" };

/**
 * The account, laid out the way Spotify lays out its profile and settings —
 * picture, figures, a list of rows, Log out at the foot — ahead of real
 * accounts, which are planned.
 *
 * **Everything here is real; only the identity isn't.** There are two shared
 * passwords and no users (lib/auth.ts), so there is no name, email or plan to
 * show, and the screen says "Test account" rather than inventing one. What it
 * does show is what this sign-in actually is: which of the two roles, when the
 * cookie runs out, what has been listened to, and controls that work — switch
 * account and log out end this sign-in, clearing saved pages clears them. Not
 * a row on it is a placeholder, so nothing has to be ripped out when accounts
 * arrive; the identity block is what changes.
 */
export default async function AccountPage() {
  const [role, expiresAt, totals, firstDay, favorites, playlists] = await Promise.all([
    getRole(),
    getSessionExpiry(),
    prisma.listenDay.aggregate({ _sum: { secondsListened: true, playCount: true } }),
    prisma.listenDay.findFirst({ orderBy: { date: "asc" }, select: { date: true } }),
    prisma.favorite.count(),
    getPlaylists(),
  ]);
  const isOwner = role === "admin";
  const seconds = totals._sum.secondsListened ?? 0;
  const plays = totals._sum.playCount ?? 0;

  const row =
    "flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition hover:bg-surface-2/40 disabled:opacity-50";

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/" />

      <header className="mb-8 flex flex-col items-center gap-3 text-center">
        <AccountPicture size={96} />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Test account</h1>
          <div className="mt-2 flex items-center justify-center gap-2 text-xs">
            <span className="rounded-full bg-accent/15 px-2.5 py-1 font-medium text-accent">
              {isOwner ? "Owner" : "Listener"}
            </span>
            <span className="rounded-full border border-border px-2.5 py-1 text-muted">
              Not a real account yet
            </span>
          </div>
        </div>
      </header>

      {/* All-time figures from ListenDay, so they agree with Home's streak. */}
      <section aria-label="Listening" className="mb-2 grid grid-cols-3 gap-2">
        <Figure value={<StreakFigure />} label="day streak" />
        <Figure value={formatListened(seconds)} label="listened" />
        <Figure value={plays.toLocaleString("en-GB")} label={plays === 1 ? "play" : "plays"} />
      </section>
      <p className="mb-8 text-center text-xs text-muted">
        {firstDay ? `Since ${formatDay(firstDay.date)}` : "Nothing played yet"}
      </p>

      <Section title="Your library">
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
      </Section>

      <Section title="Account">
        <div className={row}>
          <span className="min-w-0 flex-1">
            <span className="block text-sm">Account type</span>
            <span className="block text-xs text-muted">
              {isOwner
                ? "Owner — can add, edit and delete recitations"
                : "Listener — can browse and play, not change anything"}
            </span>
          </span>
        </div>
        {expiresAt && (
          <div className={row}>
            <span className="min-w-0 flex-1">
              <span className="block text-sm">Signed in on this phone</span>
              <span className="block text-xs text-muted">Until {formatDay(expiresAt)}</span>
            </span>
          </div>
        )}
        {/* Spotify's "Switch account": the other role is the other password,
            so switching is signing out and back in as it. */}
        <SignOutButton label="Switch account" className={`${row} text-sm`} />
      </Section>

      <Section title="This phone">
        <ClearSavedPages className={row} />
      </Section>

      <Section title="About">
        <div className={row}>
          <span className="flex-1 text-sm">Version</span>
          <span className="font-mono text-xs text-muted">
            {(process.env.NEXT_PUBLIC_BUILD_ID ?? "dev").slice(0, 7)}
          </span>
        </div>
      </Section>

      <div className="mt-10 mb-6 flex justify-center">
        <SignOutButton
          label="Log out"
          className="min-h-12 rounded-full bg-text px-10 text-sm font-semibold text-bg transition active:scale-[0.98] disabled:opacity-60"
        />
      </div>
    </div>
  );
}

function Figure({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-xl bg-surface px-2 py-4 text-center">
      <p className="text-xl font-bold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{label}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <div className="divide-y divide-border/60">{children}</div>
    </section>
  );
}

/** Whole hours once there are any, minutes before — "37h", "45 min". */
function formatListened(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes} min`;
}

/**
 * A ListenDay key (the phone's own YYYY-MM-DD) or a Date, as "3 Sep 2026".
 * A key is read as a calendar date, not an instant, so no timezone can move it.
 */
function formatDay(day: string | Date): string {
  const date = typeof day === "string" ? new Date(`${day}T12:00:00`) : day;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
