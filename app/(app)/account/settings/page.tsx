import { ChevronRight } from "lucide-react";
import BackButton from "@/components/back-button";
import PrefetchLink from "@/components/prefetch-link";
import SignOutButton from "@/components/sign-out-button";
import YourCodeRow from "@/components/your-code-row";
import { formatInviteCode } from "@/lib/invite-code";
import { ClearSavedPages, DownloadsRow } from "@/components/account-client";
import { DailyReminderPicker } from "@/components/daily-reminder";
import SkipBreaksRow from "@/components/skip-breaks-row";
import { getSessionExpiry } from "@/lib/session-role";
import { currentProfile } from "@/lib/account";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · Layl" };

/**
 * What used to fill the bottom half of the account screen — which sign-in
 * this is, when it runs out, switching, clearing saved pages, the version,
 * Log out — on a screen of its own behind one "Settings" row, the way
 * Spotify's profile keeps its settings a tap away rather than underneath.
 * Moved in Nov 2026 when the account screen became about listening.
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

  const row =
    "flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition hover:bg-surface-2/40 disabled:opacity-50";

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Settings</h1>

      {/* The daily goal isn't here: it's in the streak sheet beside the
          streak it changes, and only there (the owner's pick, Nov 2026). */}
      <Section title="Listening">
        <DailyReminderPicker className={row} />
        <SkipBreaksRow className={row} />
      </Section>

      <Section title="Account">
        {/* Label and value, the way a phone's own settings read: the row
            says what it is, not what it means. */}
        <div className={row}>
          <span className="flex-1 text-sm">Account</span>
          <span className="text-sm text-muted">{isOwner ? "Owner" : (name ?? "Listener")}</span>
        </div>
        {isOwner && (
          <PrefetchLink href="/account/timings" className={row}>
            <span className="flex-1 text-sm">Check timings</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
        )}
        {isOwner && (
          <PrefetchLink href="/account/testers" className={row}>
            <span className="flex-1 text-sm">Testers</span>
            <span className="text-sm text-muted">{testerCount === 0 ? "None" : testerCount}</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
        )}
        {/* What this phone's audio did, for whether another app's sound
            interrupts Layl (lib/audio-session.ts). */}
        {isOwner && (
          <PrefetchLink href="/account/audio-log" className={row}>
            <span className="flex-1 text-sm">Audio log</span>
            <ChevronRight size={18} className="text-muted" />
          </PrefetchLink>
        )}
        {ownCode && <YourCodeRow code={ownCode} className={row} />}
        {expiresAt && (
          <div className={row}>
            <span className="flex-1 text-sm">Signed in until</span>
            <span className="text-sm text-muted">{formatDay(expiresAt)}</span>
          </div>
        )}
        {/* Spotify's "Switch account": signing out and back in as someone
            else — the owner's password or a tester's code. */}
        <SignOutButton label="Switch account" code={ownCode} className={`${row} text-sm`} />
      </Section>

      <Section title="This phone">
        <DownloadsRow className={row} />
        <ClearSavedPages className={row} />
      </Section>

      <Section title="About">
        {/* What is kept, who sees it, and a tester's way to delete it. */}
        <PrefetchLink href="/account/privacy" className={row}>
          <span className="flex-1 text-sm">Privacy</span>
          <ChevronRight size={18} className="text-muted" />
        </PrefetchLink>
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
          code={ownCode}
          className="min-h-12 rounded-full bg-text px-10 text-sm font-semibold text-bg transition active:scale-[0.98] disabled:opacity-60"
        />
      </div>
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

function formatDay(date: Date): string {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
