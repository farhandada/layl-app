import { Ellipsis, Share, SquarePlus } from "lucide-react";

/**
 * How to add Layl to the Home Screen, as three rows. iOS delivers web push to
 * the Home Screen app only, so Settings → Notifications shows these in a
 * Safari tab, and so does the last step of first-open (Nov 25 2026): an
 * invite opens in Safari, and nothing before then told anyone to add it.
 *
 * Each row leads with the thing to look for, drawn as iOS draws it — the
 * Share arrow, the Add to Home Screen square, Layl's own icon — because the
 * owner found the rows of words "very unclear" (Nov 27 2026): they named
 * three things without showing any of them. Where Share is depends on the
 * iPhone: in Safari's bar on most, inside the ⋯ page menu on the newest
 * (looked at in the Simulator, iOS 27: the menu is at the left of the
 * address, and Share is its second row).
 */
export default function InstallStepList({ glass = false }: { glass?: boolean }) {
  return (
    <ol className={glass ? "overflow-hidden rounded-[24px] border border-white/10 bg-white/[0.055]" : "space-y-2.5"}>
      <Step
        glass={glass}
        n={1}
        label="Tap Share"
        hint={
          <>
            At the bottom of Safari. Not there? Tap <Ellipsis size={15} className="-mt-0.5 inline" aria-label="the three dots" /> first.
          </>
        }
        icon={<Share size={22} />}
      />
      <Step glass={glass} n={2} label="Add to Home Screen" hint="Scroll down the list to find it." icon={<SquarePlus size={22} />} />
      <Step
        glass={glass}
        n={3}
        label="Open Layl from your Home Screen"
        // eslint-disable-next-line @next/next/no-img-element
        icon={<img src="/icons/icon-192.png" alt="" className="size-full rounded-[10px]" />}
        plain
      />
    </ol>
  );
}

/** `glass`: on first-open's sky, rows of one pane; in Settings, the app's solid rows. */
function Step({
  n,
  label,
  hint,
  icon,
  glass,
  plain = false,
}: {
  n: number;
  label: string;
  hint?: React.ReactNode;
  icon: React.ReactNode;
  glass: boolean;
  /** The icon is a picture of its own: no blue tile behind it. */
  plain?: boolean;
}) {
  return (
    <li
      className={`flex min-h-[60px] items-center gap-3.5 px-3.5 ${
        glass ? "border-white/10 not-first:border-t" : "rounded-2xl bg-surface"
      }`}
    >
      <span
        className={`flex size-11 shrink-0 items-center justify-center rounded-[12px] ${
          plain ? "" : glass ? "bg-white/10 text-sky-300" : "bg-surface-2 text-sky-300"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 py-2">
        <span className="block text-[11px] font-bold tracking-[0.14em] text-muted uppercase">Step {n}</span>
        <span className="block text-[16px] leading-snug font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{hint}</span>}
      </span>
    </li>
  );
}
