"use client";

import Switch from "@/components/switch";
import { setSkipGaps, useSkipGaps } from "@/lib/gap-skip-state";

/**
 * Settings → Listening → Skip breaks: the switch's permanent home.
 *
 * It lived only in the player, as a bare "Skip gaps" button on every
 * recitation with a timeline — nearly all of which have no break in them,
 * so pressing it changed nothing that could be seen or heard, and the owner
 * said it wasn't clear what it meant (Nov 21 2026). Now the player shows it
 * only on a recording that has breaks, with how many; this is where it can
 * always be found, with the one line that says what a break is. That line is
 * the owner's ask, and the reason this row has a sentence when the rest of
 * Settings is labels and values.
 */
export default function SkipBreaksRow({ className, icon }: { className: string; icon?: React.ReactNode }) {
  const on = useSkipGaps();
  return (
    <div className={className}>
      {icon}
      {/* The one line saying what a break is, under the label. It was the
          group's footer, written "Skip breaks: …" so it could be told from
          Notifications above it, which read as the label said twice (walk of
          the app, Nov 25 2026). */}
      <span className="min-w-0 flex-1 py-1">
        <span className="block text-base">Skip breaks</span>
        <span className="block text-[13px] leading-snug text-muted">Al-Fatihah between rakahs, and long silences</span>
      </span>
      <Switch on={on} label="Skip breaks" onChange={setSkipGaps} />
    </div>
  );
}
