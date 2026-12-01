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
 * Taller and lighter since the same evening (option 1 of band.png, "option 1
 * was cool tho"): 20rem, not 15, and the darkening leaves the upper half of
 * the picture almost clear (10%) where the face is, so the name sits under
 * the face instead of across it. It was 42-82% dark with the name on the
 * face: "too small… u can barely see them".
 *
 * Photos are stored at up to 1200px (PHOTO_SHORT_EDGE) since Nov 30 2026;
 * before that 512, soft across a phone. A photo that works here is a wide
 * shot: the face about a quarter of the width, its centre a quarter of the
 * way down, so it sits in the clear part of the gradient. Tight headshots put
 * the face in the dark lower half ("u cant even see their face").
 */
export default function ReciterBand({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-[calc(-1*env(safe-area-inset-top,0px))] h-[calc(20rem+env(safe-area-inset-top,0px))] overflow-hidden md:rounded-b-3xl"
    >
      {/* Without this the layout's status-bar fade covers the top of the
          picture in the Home Screen app. */}
      <TopFadeAtRest />
      {photoUrl ? (
        <>
          {/* The photo itself starts under the status bar, its top row
              whole; behind the clock is a blurred copy of it. Drawn from the
              screen's top, the Dynamic Island and the clock sat on the
              reciter's head: the owner's phone, Nov 30 2026 ("it cuts off at
              the top"), and the Simulator's Home Screen app measured the
              same: Hani Arrifai's agal, 24-48pt down, entirely under the
              island. The mockups drew no island, so it never showed there. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt="" decoding="async" className="absolute inset-0 h-full w-full scale-110 object-cover object-top blur-xl" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt=""
            decoding="async"
            data-band-photo
            className="absolute inset-x-0 top-[env(safe-area-inset-top,0px)] h-[20rem] w-full object-cover object-top [mask-image:linear-gradient(transparent,black_1rem)]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(rgb(8_13_19/0.55),rgb(8_13_19/0.1)_22%,rgb(8_13_19/0.1)_46%,rgb(8_13_19/0.8)_76%,var(--color-bg)_98%)]" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_34%,rgb(52_211_153/0.2),rgb(52_211_153/0)_62%),linear-gradient(#0d1a1c,var(--color-bg))]" />
          <span className="absolute inset-x-0 top-[calc(3rem+env(safe-area-inset-top,0px))] text-center text-[7rem] font-extrabold leading-none tracking-[-0.04em] text-accent/[0.13]">
            {initials(name)}
          </span>
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-bg/0 to-bg" />
        </>
      )}
    </div>
  );
}
