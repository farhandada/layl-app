import OpenInSafari from "@/components/open-in-safari";

/**
 * An invite opened inside an app's own browser (`inAppBrowser`,
 * lib/install-walk.ts) is covered by this before anything else: the page
 * dimmed behind, an arrow up to the ••• that app keeps at the top right, and
 * the one thing to do there. The owner's pick, Dec 9 2026 (2 of three on
 * mockups/open-safari/board.png): "it only works properly if you go to
 * external browser first".
 *
 * Why a wall and not a button: the page can't leave on its own any more.
 * `x-safari-https:` (still tried, `OpenInSafari`, for the apps that follow it)
 * stopped getting out of Instagram on iPhone around March 2026, by public
 * reports, so "Open in Safari" did nothing there and "Continue here" led on
 * into a browser with no Share and no Add to Home Screen. "External browser"
 * names Instagram's own menu row and covers Chrome as the phone's default;
 * both can add Layl to the Home Screen.
 *
 * Instagram's bar sits above the page, so the arrow runs off the page's top
 * edge toward it. Its ••• is drawn from memory, not seen here: the Simulator
 * has no Instagram. Nothing under the wall can be tapped.
 */
export default function InAppGate({ safariHref }: { safariHref: string }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Open in your browser"
      className="fixed inset-0 z-[90] bg-[rgba(4,8,12,0.92)] backdrop-blur-[6px]"
    >
      <OpenInSafari href={safariHref} />
      <svg
        aria-hidden
        className="absolute top-1.5 right-3"
        width="160"
        height="250"
        viewBox="0 0 160 250"
        fill="none"
        stroke="#fff"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M 20 246 C 22 150, 120 110, 140 10" />
        <path d="M 127 22 L 140 6 L 151 25" />
      </svg>
      <div className="absolute inset-x-7 top-[268px] text-center">
        <p className="text-[30px] leading-[1.15] font-extrabold tracking-[-0.02em] text-white">
          Tap <span aria-label="the three dots">•••</span>
          <br />
          then Open in
          <br />
          external browser
        </p>
        <p className="mt-3.5 text-base text-[#cbd5e1]">Layl opens in Safari or Chrome</p>
      </div>
    </div>
  );
}
