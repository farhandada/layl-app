import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import { SettingsGroup } from "@/components/settings-group";
import { currentAccount } from "@/lib/account";
import { USAGE_EVENTS, type UsageGroup } from "@/lib/usage-events";
import { readErrors, readUsage } from "@/lib/usage-store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Usage · Layl" };

const GROUPS: UsageGroup[] = ["Setup", "Screens", "Features", "Problems", "Speed"];

/**
 * Settings → Usage, owner only: how often each part of Layl is used, today
 * and over the last seven days, for everyone at once (the owner, Dec 9
 * 2026). Built only from UsageCount, which holds no account and nothing
 * about listening (lib/usage-events.ts); there is nothing here to break
 * down by person, by design. Setup reads top to bottom in the order a new
 * person meets it, so where people stop shows as the step where the number
 * falls. Screens and features with no use this week are still listed: an
 * unused feature is the point of looking.
 */
export default async function UsagePage() {
  if ((await currentAccount()).role !== "admin") notFound();
  const [totals, broke] = await Promise.all([readUsage(7), readErrors(7)]);
  const entries = Object.entries(USAGE_EVENTS);
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 text-2xl font-bold tracking-tight">Usage</h1>
      <p className="mt-1 text-sm text-muted">Everyone together · last 7 days</p>
      {GROUPS.map((group) => {
        const rows = entries.filter(([, e]) => e.group === group);
        const sorted =
          group === "Screens" || group === "Features"
            ? [...rows].sort(([a], [b]) => (totals.get(b)?.week ?? 0) - (totals.get(a)?.week ?? 0))
            : rows;
        return (
          <SettingsGroup key={group} title={group}>
            <div className="flex min-h-10 items-center px-4 text-xs font-semibold text-muted">
              <span className="flex-1" />
              <span className="w-14 text-right">Today</span>
              <span className="w-16 text-right">7 days</span>
            </div>
            {sorted.map(([event, e]) => {
              const t = totals.get(event);
              const week = t?.week ?? 0;
              return (
                <div key={event} className="flex min-h-12 items-center px-4">
                  <span className={`flex-1 text-[15px] ${week === 0 ? "text-muted" : ""}`}>{e.label}</span>
                  <span className="w-14 text-right text-[15px] text-muted tabular-nums">{t?.today ?? 0}</span>
                  <span className="w-16 text-right text-[15px] font-semibold tabular-nums">{week}</span>
                </div>
              );
            })}
          </SettingsGroup>
        );
      })}
      {broke.length > 0 && (
        <SettingsGroup title="What broke">
          {broke.map((line) => (
            <div key={`${line.screen}|${line.text}`} className="flex min-h-12 items-center gap-4 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px]">{USAGE_EVENTS[`screen:${line.screen}` as keyof typeof USAGE_EVENTS]?.label ?? "Another screen"}</span>
                <span className="mt-0.5 block text-[13px] break-words text-muted">{line.text}</span>
              </span>
              <span className="text-[15px] font-semibold tabular-nums">{line.n}</span>
            </div>
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}
