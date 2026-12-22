import { initials } from "@/lib/avatar";
import TopFadeAtRest from "@/components/top-fade-at-rest";
import { INITIALS_ATTR } from "@/lib/picture-fallback";
import { pictureSrc } from "@/lib/picture-src";

/**
 * The top of a reciter's page: a blurred, darkened copy of their photo from
 * edge to edge, fading into the page. The photo itself is ReciterCover, a
 * sharp square the page lays over this.
 *
 * The owner's pick, option B of mockups/reciter-profile/hero.png (Nov 30
 * 2026, late): "pic just isn't cooking". Until then the photo itself ran edge
 * to edge (3A of mockups/reciter-page, then 20rem tall), which asked every
 * photo to be a wide shot some 1200px across: Abu Bakr Al Shatri's is 500px
 * square, soft at that width, with the name and the dark fade over the lower
 * half of the face. At 11.5rem a 500px photo is drawn near its own size, and
 * nothing is laid over it. The owner picks the photos by hand from here on.
 *
 * With no photo it is still N3-1 — a soft green light with the initials large
 * and faint in the middle — and the name stays at the left on both.
 *
 * Runs up under the status bar (the page's main pays the inset as padding)
 * and out through the page's side padding. Only the blur is behind the clock
 * and the Dynamic Island, so neither can sit on the reciter's head.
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
          {/* On a layer of its own (will-change) so its 64px blur is drawn
              once: redrawn under the rising player it froze 75-140ms frames
              on every opening from this page (cover-art.tsx, the other
              half; `pnpm test:motion`). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pictureSrc(photoUrl)} alt="" decoding="async" {...{ [INITIALS_ATTR]: initials(name) }} className="absolute inset-0 h-full w-full scale-125 object-cover opacity-55 blur-3xl saturate-125 will-change-transform" />
          <div className="absolute inset-0 bg-[linear-gradient(rgb(8_13_19/0.15),var(--color-bg)_88%)]" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_34%,rgb(52_211_153/0.2),rgb(52_211_153/0)_62%),linear-gradient(#0d1a1c,var(--color-bg))]" />
          <span data-band-initials className="absolute inset-x-0 top-[calc(3rem+env(safe-area-inset-top,0px))] text-center text-[7rem] font-extrabold leading-none tracking-[-0.04em] text-accent/[0.13]">
            {initials(name)}
          </span>
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-bg/0 to-bg" />
        </>
      )}
    </div>
  );
}

/**
 * The reciter's photo, sharp, in the page's flow above their name. Square
 * because the stored photo is the square face crop (Reciter.photoUrl). One
 * that can't be fetched is their initials, here and in the blur behind
 * (lib/picture-fallback.ts); it was an empty square until Dec 21 2026.
 */
export function ReciterCover({ name, photoUrl, className = "mx-auto mb-5 mt-1" }: { name: string; photoUrl: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={pictureSrc(photoUrl)}
      alt=""
      decoding="async"
      data-band-photo
      {...{ [INITIALS_ATTR]: initials(name) }}
      className={`block h-[11.5rem] w-[11.5rem] rounded-[14px] object-cover shadow-[0_18px_44px_rgb(0_0_0/0.55)] ${className}`}
    />
  );
}
