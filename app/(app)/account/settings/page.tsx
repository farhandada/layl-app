import Link from "next/link";
import {
  AudioLines,
  Bell,
  ChartColumn,
  ChevronRight,
  Download,
  FastForward,
  KeyRound,
  LifeBuoy,
  RotateCcw,
  ScrollText,
  Trash2,
  Shield,
  Users,
} from "lucide-react";
import BackButton from "@/components/back-button";
import DeleteMyData from "@/components/delete-my-data";
import PrefetchLink from "@/components/prefetch-link";
import SignOutButton from "@/components/sign-out-button";
import YourCodeRow from "@/components/your-code-row";
import { AccountPicture } from "@/components/account-avatar";
import { SETTINGS_ROW as row, SettingsGroup, SettingsIcon } from "@/components/settings-group";
import { formatInviteCode } from "@/lib/invite-code";
import { ClearSavedPages, DownloadsRow } from "@/components/account-client";
import { DailyReminderPicker } from "@/components/daily-reminder";
import SkipBreaksRow from "@/components/skip-breaks-row";
import { getSessionExpiry } from "@/lib/session-role";
import { currentProfile } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { countRecentFeedback } from "@/lib/testers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · Layl" };

/**
 * What used to fill the bottom half of the account screen — which sign-in
 * this is, when it runs out, switching, clearing saved pages, the version,
 * Log out — on a screen of its own behind one "Settings" row, the way
 * Spotify's profile keeps its settings a tap away rather than underneath.
 * Moved in Nov 2026 when the account screen became about listening; drawn
 * as grouped cards since Nov 22 (components/settings-group.tsx).
 */
export default async function SettingsPage() {
  const [{ role, name, accountId }, expiresAt] = await Promise.all([
    currentProfile(),
    getSessionExpiry(),
  ]);
  const isOwner = role === "admin";
  // A tester's own code and nobody else's: looked up by the signed-in
  // account, never by anything the request names.
  const ownCode = isOwner
    ? null
    : await prisma.account
        .findUnique({ where: { id: accountId }, select: { inviteCode: true } })
        // Written the way the invite wrote it, "K7QM-2XPA": it was shown here
        // as eight letters run together, a different-looking thing from the
        // one in their messages.
        .then((row) => (row?.inviteCode ? formatInviteCode(row.inviteCode) : null))
        .catch(() => null);
  const testerCount = isOwner
    ? await prisma.account.count({ where: { role: "listener", disabledAt: null } })
    : 0;
  // Testers' notes from the last week, on the row that leads to them: the
  // owner asked where suggestions go, having seen none (Nov 22 2026). There
  // were none, and nothing anywhere said when one arrived.
  const recentNotes = isOwner ? await countRecentFeedback() : 0;

  // Which sign-in this is and when it runs out, folded into the card at the
  // top: they were two rows of their own ("Account · Owner", "Signed in
  // until") in a list that read as a form.
  const until = expiresAt ? `signed in until ${formatDay(expiresAt)}` : null;
  // "Owner" once: as the title when the owner's account has no name of its
  // own, else ahead of the date.
  const title = name && name !== "Owner" ? name : isOwner ? "Owner" : "Listener";
  const subtitle =
    isOwner && title !== "Owner" ? ["Owner", until].filter(Boolean).join(" · ") : until ? capitalize(until) : "";

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-6 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      <h1 className="mt-1 mb-5 text-3xl font-bold tracking-tight">Settings</h1>

      <PrefetchLink
        href="/account"
        className="flex items-center gap-3.5 rounded-2xl bg-surface px-3.5 py-3.5 transition active:bg-surface-2/60"
      >
        <AccountPicture size={56} role={role} name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold">{title}</span>
          {subtitle && <span className="mt-0.5 block truncate text-sm text-muted">{subtitle}</span>}
        </span>
        <ChevronRight size={18} className="text-muted" />
      </PrefetchLink>

      {/* The daily goal isn't here: it's in the streak sheet beside the
          streak it changes, and only there (the owner's pick, Nov 2026). */}
      <SettingsGroup title="Listening" footer="Skip breaks: Al-Fatihah between rakahs, and long silences.">
        <DailyReminderPicker className={row} icon={<SettingsIcon icon={Bell} tint="#5b4bd6" />} />
        <SkipBreaksRow className={row} icon={<SettingsIcon icon={FastForward} tint="#0f8f6a" />} />
      </SettingsGroup>

      {isOwner ? (
        <SettingsGroup title="Owner">
          <PrefetchLink href="/account/testers" className={row}>
            <SettingsIcon icon={Users} tint="#2f6fe0" />
            <span className="flex-1 text-base">Testers</span>
            {recentNotes > 0 && (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-black">
                {recentNotes} new {recentNotes === 1 ? "note" : "notes"}
              </span>
            )}
            <span className="text-base text-muted">{testerCount === 0 ? "None" : testerCount}</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          {/* Totals of how testers listen, no names (lib/insights.ts). */}
          <PrefetchLink href="/account/insights" className={row}>
            <SettingsIcon icon={ChartColumn} tint="#0f8f6a" />
            <span className="flex-1 text-base">Hilal</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          <PrefetchLink href="/account/timings" className={row}>
            <SettingsIcon icon={AudioLines} tint="#d9822b" />
            <span className="flex-1 text-base">Check timings</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
          {/* What this phone's audio did, for whether another app's sound
              interrupts Layl (lib/audio-session.ts). */}
          <PrefetchLink href="/account/audio-log" className={row}>
            <SettingsIcon icon={ScrollText} tint="#56606c" />
            <span className="flex-1 text-base">Audio log</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
        </SettingsGroup>
      ) : (
        <SettingsGroup title="Account">
          {ownCode && (
            <YourCodeRow code={ownCode} className={row} icon={<SettingsIcon icon={KeyRound} tint="#b7791f" />} />
          )}
          {/* Where Apple asks account deletion to be found: in the
              account's settings, named as what it does (5.1.1(v)). The
              same as Privacy → Delete my data. */}
          <DeleteMyData
            label="Delete account"
            className={`${row} text-base text-red-400`}
            icon={<SettingsIcon icon={Trash2} tint="#c2413b" />}
          />
        </SettingsGroup>
      )}

      <SettingsGroup title="This phone">
        <DownloadsRow className={row} icon={<SettingsIcon icon={Download} tint="#2a9d8f" />} />
        <ClearSavedPages className={row} icon={<SettingsIcon icon={RotateCcw} tint="#56606c" />} />
      </SettingsGroup>

      <SettingsGroup title="About">
        {/* What is kept, who sees it, and a tester's way to delete it. */}
        <PrefetchLink href="/account/privacy" className={row}>
          <SettingsIcon icon={Shield} tint="#3a4756" />
          <span className="flex-1 text-base">Privacy Policy</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
        {/* The public support page the App Store asks for (app/support). */}
        <Link href="/support" className={row}>
          <SettingsIcon icon={LifeBuoy} tint="#3a4756" />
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

      <p className="mt-5 text-center text-xs text-muted">
        Layl · version <span className="font-mono">{(process.env.NEXT_PUBLIC_BUILD_ID ?? "dev").slice(0, 7)}</span>
      </p>
    </div>
  );
}

function formatDay(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
