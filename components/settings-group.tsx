import type { LucideIcon } from "lucide-react";

/**
 * Settings is drawn the way an iPhone's own Settings app is: rows grouped on
 * rounded cards under small headings, each with a coloured icon. The owner
 * picked it from two mock-ups on Nov 22 2026, over a flat list with a line
 * under each row, after calling the old screen (bare rows under bold
 * headings) "low-key really mid".
 */

/** A row's classes inside a group: 52px, the label after a 30px icon. */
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
        <h2 className="mx-1 mb-2 text-[13px] font-semibold tracking-[0.04em] text-muted uppercase">{title}</h2>
      )}
      {/* Dividers start after the icon, as iOS draws them. */}
      <div
        className={`overflow-hidden rounded-2xl bg-surface [&>*+*:not(.fixed)]:border-t [&>*+*:not(.fixed)]:border-border/70 ${
          inset ? "[&>*+*:not(.fixed)]:[border-image:linear-gradient(to_right,transparent_56px,var(--color-border)_56px)_1]" : ""
        }`}
      >
        {children}
      </div>
      {footer && <p className="mx-3.5 mt-2 text-[13px] leading-snug text-muted">{footer}</p>}
    </section>
  );
}

/** The coloured square an iOS settings row leads with. */
export function SettingsIcon({ icon: Icon, tint }: { icon: LucideIcon; tint: string }) {
  return (
    <span
      aria-hidden
      className="flex size-[30px] shrink-0 items-center justify-center rounded-lg text-white"
      style={{ background: tint }}
    >
      <Icon size={17} strokeWidth={2.2} />
    </span>
  );
}
