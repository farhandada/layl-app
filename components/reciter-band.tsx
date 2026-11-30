import { initials } from "@/lib/avatar";
import TopFadeAtRest from "@/components/top-fade-at-rest";

/**
 * The top of a reciter's page: their photo as a short band from edge to
 * edge, fading into the page, with the name laid over it by the page.
 *
 * The owner's picks from mockups/reciter-page (Nov 30 2026). They chose the
 * small header (3) and then asked for "the full thing" of the big-photo
 * option "but smaller": this is 3A. With no photo it is N3-1 — a soft green
 * light with the initials large and faint in the middle — so every reciter's
 * page has the same shape and the name stays at the left on both.
 *
 * Runs up under the status bar (the page's main pays the inset as padding)
 * and out through the page's side padding. The gradient is what keeps the
 * name readable on any photograph: dark at the top for the back button and
 * clock, lighter through the middle, and all the way to the page's colour by
 * the bottom edge, so there is no line where the picture stops.
 *
 * Photos are stored at 512px at most (PHOTO_SHORT_EDGE), so one stretched
 * across a phone is soft; the darkening hides most of it. A wider picture
 * per reciter is the fix, and not built.
 */
export default function ReciterBand({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-[calc(-1*env(safe-area-inset-top,0px))] h-[calc(15rem+env(safe-area-inset-top,0px))] overflow-hidden md:rounded-b-3xl"
    >
      {/* Without this the layout's status-bar fade covers the top of the
          picture in the Home Screen app. */}
      <TopFadeAtRest />
      {photoUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt="" decoding="async" className="h-full w-full object-cover object-[50%_22%]" />
          <div className="absolute inset-0 bg-[linear-gradient(rgb(8_13_19/0.72),rgb(8_13_19/0.42)_28%,rgb(8_13_19/0.82)_66%,var(--color-bg)_97%)]" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_34%,rgb(52_211_153/0.2),rgb(52_211_153/0)_62%),linear-gradient(#0d1a1c,var(--color-bg))]" />
          <span className="absolute inset-x-0 top-[calc(1.25rem+env(safe-area-inset-top,0px))] text-center text-[7rem] font-extrabold leading-none tracking-[-0.04em] text-accent/[0.13]">
            {initials(name)}
          </span>
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-bg/0 to-bg" />
        </>
      )}
    </div>
  );
}
