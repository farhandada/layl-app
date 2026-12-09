import { Compass, Ellipsis, EllipsisVertical, Menu, Share, SquarePlus } from "lucide-react";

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
 * iPhone: in Safari's bar on most, inside the page menu at the left of the
 * address on the newest. That menu's button is drawn as ⋯ or as ≡ depending
 * on the version and Safari's tab layout — the Simulator's iOS 27.2 draws ≡
 * with Share as its first row (Nov 27 2026), where this said only ⋯ — so
 * the hint names both. The same Safari keeps Add to Home Screen behind the
 * share sheet's View More, not further down a list, so step 2 names both.
 */
export default function InstallStepList({ glass = false, inApp = false }: { glass?: boolean; inApp?: boolean }) {
  if (inApp) return <InAppStepList glass={glass} />;
  return (
    <ol className={glass ? "overflow-hidden rounded-[24px] border border-white/10 bg-white/[0.055]" : "space-y-2.5"}>
      <Step
        glass={glass}
        n={1}
        label="Tap Share"
        hint={
          <>
            At the bottom of Safari. Not there? Tap <Ellipsis size={15} className="-mt-0.5 inline" aria-label="the three dots" /> or{" "}
            <Menu size={15} className="-mt-0.5 inline" aria-label="the three lines" /> next to the address first.
          </>
        }
        icon={<Share size={22} />}
      />
      <Step glass={glass} n={2} label="Add to Home Screen" hint="Scroll down the list, or tap View More, to find it." icon={<SquarePlus size={22} />} />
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

/**
 * Inside an app's own browser (`inAppBrowser`, lib/install-walk.ts): an
 * invite sent as an Instagram DM opens there (the launch, Dec 8 2026), and
 * Instagram's browser has no Share and no Add to Home Screen. So step 1 is
 * leaving for Safari, by the ⋯ at the top right; Safari opens signed out,
 * and the code shown under these rows signs them in.
 */
function InAppStepList({ glass }: { glass: boolean }) {
  return (
    <ol className={glass ? "overflow-hidden rounded-[24px] border border-white/10 bg-white/[0.055]" : "space-y-2.5"}>
      <Step
        glass={glass}
        n={1}
        label="Open in Safari"
        hint={
          <>
            Tap <Ellipsis size={15} className="-mt-0.5 inline" aria-label="the three dots" /> at the top right, then Open in external browser.
          </>
        }
        icon={<Compass size={22} />}
      />
      <Step glass={glass} n={2} label="Add to Home Screen" hint="In Safari: Share, then Add to Home Screen." icon={<SquarePlus size={22} />} />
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

/**
 * The same three rows for Chrome on Android (Nov 27 2026, for the owner's
 * parents), where the install event never came: Chrome keeps it in the ⋮ menu
 * at the top right, named "Add to home screen" or "Install app" depending on
 * the version, so step 2 names both.
 */
export function AndroidInstallStepList({ glass = false }: { glass?: boolean }) {
  return (
    <ol className={glass ? "overflow-hidden rounded-[24px] border border-white/10 bg-white/[0.055]" : "space-y-2.5"}>
      <Step glass={glass} n={1} label="Tap the menu" hint="The three dots at the top right of Chrome." icon={<EllipsisVertical size={22} />} />
      <Step glass={glass} n={2} label="Add to home screen" hint="Or Install app. Then tap Install." icon={<SquarePlus size={22} />} />
      <Step
        glass={glass}
        n={3}
        label="Open Layl from your home screen"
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
