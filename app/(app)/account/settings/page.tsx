import Link from "next/link";
import {
  Bell,
  ChevronRight,
  Download,
  FastForward,
  Globe,
  Inbox,
  KeyRound,
  LifeBuoy,
  ScrollText,
  Trash2,
  Shield,
  Users,
  UsersRound,
  BarChart3,
  MessageSquare,
} from "lucide-react";
import BackButton from "@/components/back-button";
import DeleteMyData from "@/components/delete-my-data";
import PrefetchLink from "@/components/prefetch-link";
import SignOutButton from "@/components/sign-out-button";
import YourCodeRow from "@/components/your-code-row";
import { SETTINGS_ROW as row, SettingsGroup, SettingsIcon } from "@/components/settings-group";
import { DownloadsRow } from "@/components/account-client";
import { NotificationsRow } from "@/components/daily-reminder";
import SkipBreaksRow from "@/components/skip-breaks-row";
import TimeZoneRow from "@/components/time-zone-row";
import { NO_DAY_ZONE } from "@/lib/day-zone";
import { readDayZone } from "@/lib/day-zone-store";
import ShowProfileRow from "@/components/show-profile-row";
import { profileSharing } from "@/lib/friends";
import { getSessionExpiry } from "@/lib/session-role";
import { currentInviteCode, currentProfile } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { countUnreadFeedback } from "@/lib/testers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · Layl" };

/**
 * What used to fill the bottom half of the account screen — which sign-in
 * this is, when it runs out, switching, the version,
 * Log out — on a screen of its own behind one "Settings" row, the way
 * Spotify's profile keeps its settings a tap away rather than underneath.
 * Moved in Nov 2026 when the account screen became about listening; drawn
 * as grouped cards since Nov 22 (components/settings-group.tsx).
 *
 * No rows for Check timings (/account/timings) or Clear saved pages: the
 * owner took them out on Nov 27 2026. Audio log came off with them and is
 * back for now, at the owner's word the same day.
 */
export default async function SettingsPage() {
  const [{ role, accountId }, expiresAt] = await Promise.all([
    currentProfile(),
    getSessionExpiry(),
  ]);
  const [sharing, dayZone] = await Promise.all([profileSharing(accountId), readDayZone(accountId)]);
  const isOwner = role === "admin";
  // Written the way the invite wrote it (lib/account.ts).
  const ownCode = isOwner ? null : await currentInviteCode();
  const testerCount = isOwner
    ? await prisma.account.count({ where: { role: "listener", disabledAt: null } })
    : 0;
  // Testers' notes not yet opened, on the row that leads to them: the
  // owner asked where suggestions go, having seen none (Nov 22 2026). There
  // were none, and nothing anywhere said when one arrived. On Testers' row
  // until Nov 30 2026, when Feedback became a row of its own; the last 7
  // days until Dec 15 2026, when notes got a read state.
  const recentNotes = isOwner ? await countUnreadFeedback() : 0;

  // Which sign-in this is lives on the account screen now (picture and
  // name); only when it runs out is said here, at the foot by the version.
  // The card at the top that held both went on Dec 5 2026 with the owner's
  // pick of Settings 3 (mockups/profile/board-settings.png): it repeated the
  // screen Settings is opened from.
  const until = expiresAt ? `Signed in until ${formatDay(expiresAt)}` : null;

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-6 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      <h1 className="mt-1 mb-5 text-3xl font-bold tracking-tight">Settings</h1>

      {/* The daily goal isn't here: it's in the streak sheet beside the
          streak it changes, and only there (the owner's pick, Nov 2026). */}
      <SettingsGroup title="Listening">
        <NotificationsRow className={row} icon={<SettingsIcon icon={Bell} />} />
        <TimeZoneRow initial={dayZone ?? NO_DAY_ZONE} className={row} icon={<SettingsIcon icon={Globe} />} />
        <SkipBreaksRow className={row} icon={<SettingsIcon icon={FastForward} />} />
      </SettingsGroup>

      {/* Whether friends may open your profile (lib/friends.ts): the switch
          the one-time sheet showed, kept where it can be found again. */}
      <SettingsGroup title="Friends">
        <ShowProfileRow initial={sharing.showProfile} className={row} icon={<SettingsIcon icon={UsersRound} />} />
      </SettingsGroup>

      {isOwner ? (
        <SettingsGroup title="Owner">
          {/* Above Testers and not behind its code (app/(app)/account/feedback):
              the owner's pick, 1 of three mock-ups, Nov 30 2026. */}
          <PrefetchLink href="/account/feedback" className={row}>
            <SettingsIcon icon={Inbox} />
            <span className="flex-1 text-base">Feedback</span>
            {recentNotes > 0 && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-black">
                {recentNotes} new
              </span>
            )}
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          {/* Taps and screens for everyone at once, never anyone's own
              (app/(app)/account/usage); the owner's ask, Dec 9 2026. */}
          <PrefetchLink href="/account/usage" className={row}>
            <SettingsIcon icon={BarChart3} />
            <span className="flex-1 text-base">Usage</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          <PrefetchLink href="/account/testers" className={row}>
            <SettingsIcon icon={Users} />
            <span className="flex-1 text-base">Testers</span>
            <span className="text-base text-muted">{testerCount === 0 ? "None" : testerCount}</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          {/* Back for a few days from Nov 27 2026, to catch the Instagram
              overlap in this phone's log (lib/audio-session.ts); comes off
              again once a paste has said what happened. */}
          <PrefetchLink href="/account/audio-log" className={row}>
            <SettingsIcon icon={ScrollText} />
            <span className="flex-1 text-base">Audio log</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
        </SettingsGroup>
      ) : (
        <SettingsGroup title="Account">
          {/* What they sent from Feedback and where each stands (the owner's
              pick 6 of mockups/feedback-flow, Dec 15 2026). */}
          <PrefetchLink href="/account/feedback" className={row}>
            <SettingsIcon icon={MessageSquare} />
            <span className="flex-1 text-base">Your feedback</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          {ownCode && (
            <YourCodeRow code={ownCode} className={row} icon={<SettingsIcon icon={KeyRound} />} />
          )}
          {/* Where Apple asks account deletion to be found: in the
              account's settings, named as what it does (5.1.1(v)). The
              same as Privacy → Delete my data. */}
          <DeleteMyData
            label="Delete account"
            className={`${row} text-base text-red-400`}
            icon={<SettingsIcon icon={Trash2} danger />}
          />
        </SettingsGroup>
      )}

      <SettingsGroup title="This phone">
        <DownloadsRow className={row} icon={<SettingsIcon icon={Download} />} />
      </SettingsGroup>

      <SettingsGroup title="About">
        {/* What is kept, who sees it, and a tester's way to delete it. */}
        <PrefetchLink href="/account/privacy" className={row}>
          <SettingsIcon icon={Shield} />
          <span className="flex-1 text-base">Privacy Policy</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
        {/* The public support page the App Store asks for (app/support). */}
        <Link href="/support" className={row}>
          <SettingsIcon icon={LifeBuoy} />
          <span className="flex-1 text-base">Help &amp; support</span>
          <ChevronRight size={18} className="text-muted" />
        </Link>
      </SettingsGroup>

      {/* Spotify's "Switch account": signing out and back in as someone
          else — the owner's password or a tester's code. Log out in red, on
          its own card at the foot, as iOS sets apart what ends a session. */}
      <SettingsGroup inset={false}>
        <SignOutButton
          label="Switch account"
          code={ownCode}
          className="flex min-h-[52px] w-full items-center justify-center text-base transition active:bg-surface-2/60 disabled:opacity-50"
        />
        <SignOutButton
          label="Log out"
          code={ownCode}
          className="flex min-h-[52px] w-full items-center justify-center text-base font-semibold text-red-400 transition active:bg-surface-2/60 disabled:opacity-50"
        />
      </SettingsGroup>

      {until && <p className="mt-5 text-center text-xs text-muted">{until}</p>}
      <p className={`${until ? "mt-1" : "mt-5"} text-center text-xs text-muted`}>
        Layl · version <span className="font-mono">{(process.env.NEXT_PUBLIC_BUILD_ID ?? "dev").slice(0, 7)}</span>
      </p>
    </div>
  );
}

function formatDay(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

