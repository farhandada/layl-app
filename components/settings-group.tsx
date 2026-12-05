import type { LucideIcon } from "lucide-react";

/**
 * Settings is drawn the way an iPhone's own Settings app is: rows grouped on
 * rounded cards under small headings. The owner picked it from two mock-ups
 * on Nov 22 2026, over a flat list with a line under each row, after calling
 * the old screen (bare rows under bold headings) "low-key really mid".
 *
 * Each row leads with a grey line icon, and the headings are written as
 * words, not capitals: until Dec 5 2026 the icons sat on iOS's coloured
 * squares, which the owner called generic, and picked 3 of
 * mockups/profile/board-settings.png over green icons and no icons.
 */

/** A row's classes inside a group: 52px, the label after a 22px icon. */
export const SETTINGS_ROW =
  "flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2 text-left transition active:bg-surface-2/60 disabled:opacity-50";

export function SettingsGroup({
  title,
  footer,
  inset = true,
  children,
}: {
  title?: string;
  footer?: string;
  /** Lines start after the icon; off for a group of centred buttons. */
  inset?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-7">
      {title && (
        <h2 className="mx-1 mb-2 text-sm font-semibold text-muted">{title}</h2>
      )}
      {/* Dividers start after the icon, as iOS draws them. */}
      <div
        className={`overflow-hidden rounded-2xl bg-surface [&>*+*:not(.fixed)]:border-t [&>*+*:not(.fixed)]:border-border/70 ${
          inset ? "[&>*+*:not(.fixed)]:[border-image:linear-gradient(to_right,transparent_48px,var(--color-border)_48px)_1]" : ""
        }`}
      >
        {children}
      </div>
      {footer && <p className="mx-3.5 mt-2 text-[13px] leading-snug text-muted">{footer}</p>}
    </section>
  );
}

/** The grey line icon a settings row leads with; red beside a red label. */
export function SettingsIcon({ icon: Icon, danger = false }: { icon: LucideIcon; danger?: boolean }) {
  return (
    <Icon aria-hidden size={22} strokeWidth={1.8} className={`shrink-0 ${danger ? "text-red-400" : "text-muted"}`} />
  );
}
