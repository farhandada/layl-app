import { Share, SquarePlus } from "lucide-react";

/**
 * How to add Layl to the Home Screen, as three rows. iOS delivers web push to
 * the Home Screen app only, so Settings → Notifications shows these in a
 * Safari tab, and so does the last step of first-open (Nov 25 2026): an
 * invite opens in Safari, and nothing before then told anyone to add it.
 */
export default function InstallStepList() {
  return (
    <ol className="space-y-2.5">
      {/* Newer Safari keeps Share in the ⋯ menu rather than the bar
          (seen in the Simulator, Nov 24 2026). */}
      <Step n={1} label="Tap Share" hint="In the ⋯ menu if it isn't in the bar" icon={<Share size={18} />} />
      <Step n={2} label="Add to Home Screen" icon={<SquarePlus size={18} />} />
      <Step n={3} label="Open Layl from there" />
    </ol>
  );
}

function Step({ n, label, hint, icon }: { n: number; label: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <li className="flex min-h-14 items-center gap-3.5 rounded-2xl bg-surface px-3.5">
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold">{n}</span>
      <span className="min-w-0 flex-1 py-2">
        <span className="block text-base">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
      {icon && <span className="flex size-[34px] items-center justify-center rounded-lg bg-surface-2 text-sky-300">{icon}</span>}
    </li>
  );
}
