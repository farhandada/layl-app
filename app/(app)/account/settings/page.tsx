import BackButton from "@/components/back-button";
import SignOutButton from "@/components/sign-out-button";
import { ClearSavedPages, DailyGoalPicker, DownloadsRow } from "@/components/account-client";
import { getRole, getSessionExpiry } from "@/lib/session-role";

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
  const [role, expiresAt] = await Promise.all([getRole(), getSessionExpiry()]);
  const isOwner = role === "admin";

  const row =
    "flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition hover:bg-surface-2/40 disabled:opacity-50";

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Settings</h1>

      <Section title="Listening">
        <DailyGoalPicker className={row} />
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
        <DownloadsRow className={row} />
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
