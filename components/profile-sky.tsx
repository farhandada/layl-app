import TopFadeAtRest from "@/components/top-fade-at-rest";

/**
 * The top of the account screen: a night sky behind the picture, which sits
 * in it like the moon (the owner's pick, header 2 of
 * mockups/profile/board-header.png, Dec 5 2026, over a green fade with the
 * picture at the left and a plain centred header).
 *
 * The picture is Discover's "still" night (public/discover-scenes, sky and
 * land only, as every scene there is), shipped with the app rather than
 * fetched from the bucket, so it paints with the page.
 *
 * Runs up under the status bar like the reciter band (reciter-band.tsx):
 * the page's main pays the inset as padding, and TopFadeAtRest keeps the
 * layout's status-bar fade off it while the page is at its top.
 */
export default function ProfileSky() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-[calc(-1*env(safe-area-inset-top,0px))] h-[calc(17.25rem+env(safe-area-inset-top,0px))] overflow-hidden md:rounded-b-3xl"
    >
      <TopFadeAtRest />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/discover-scenes/still-1.webp"
        alt=""
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover opacity-90"
      />
      <div className="absolute inset-0 bg-[linear-gradient(rgb(8_13_19/0.15),rgb(8_13_19/0.2)_45%,var(--color-bg))]" />
    </div>
  );
}
