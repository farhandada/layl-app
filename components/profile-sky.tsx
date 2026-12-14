import TopFadeAtRest from "@/components/top-fade-at-rest";
import { scenePlaceholder, sceneUrl } from "@/lib/clip-scene";

/** Discover's "still" night, first picture. */
const STILL = { scene: "still", variant: 0 } as const;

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
      {/* The same sky small and inline, so the header is the sky from its
          first frame, the picture drawn over it when in (the scenes' address
          is kept across deploys: lib/clip-scene.ts `sceneUrl`). */}
      <div className="absolute inset-0 overflow-hidden opacity-90">
        <span
          className="absolute -inset-6 bg-cover bg-center"
          style={{
            backgroundImage: `url(${scenePlaceholder(STILL)})`,
            filter: "blur(16px) var(--profile-sky-filter, )",
            transition: "filter 900ms ease",
          }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sceneUrl(STILL)} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover" style={{ filter: "var(--profile-sky-filter, none)", transition: "filter 900ms ease" }} />
      </div>
      {/* Leant toward the colour of the person's picture, with a faint glow
          of it behind them (components/profile-colour.tsx); green has none. */}
      <div
        className="profile-ease absolute inset-0"
        style={{
          background:
            "radial-gradient(70% 60% at 50% 48%, color-mix(in srgb, var(--color-accent) 16%, transparent), transparent 70%)",
          opacity: "var(--profile-sky-glow, 0)",
          transition: "opacity 900ms ease, --profile-accent 900ms ease",
        }}
      />
      <div className="absolute inset-0 bg-[linear-gradient(rgb(8_13_19/0.15),rgb(8_13_19/0.2)_45%,var(--color-bg))]" />
    </div>
  );
}
