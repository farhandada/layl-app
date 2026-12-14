import { initials } from "@/lib/avatar";
import { INITIALS_ATTR } from "@/lib/picture-fallback";
import { pictureSrc } from "@/lib/picture-src";

/**
 * A reciter's picture, with an automatic fallback.
 *
 * When `src` is set it renders that image. Otherwise it draws the reciter's
 * initials in the app's green on a dark disc — the same treatment as the
 * account picture. Until Nov 2026 each name got its own pastel (a baby-blue
 * "AA" for Abdullah Abualnaja), the loudest thing on Home and Account and
 * nothing to do with the night palette. Pure, so this
 * renders on the server without a hydration mismatch.
 *
 * Sizing and shape come from `className` (e.g. "h-11 w-11 rounded-full").
 */
export default function ReciterAvatar({
  name,
  src,
  className = "",
  /**
   * Set this only for an avatar that is on screen the moment the page paints.
   *
   * Everything else loads lazily, and the default is that way round because of
   * what these cost on a phone: home draws nine of them, Next finds each <img>
   * in the server output and emits a `<link rel="preload" as="image">` for it,
   * and eight of the nine were being fetched at that priority while sitting
   * below the fold — ahead of the JavaScript that has to run before a tap does
   * anything. `loading="lazy"` takes an image out of that preload set as well
   * as deferring the fetch, which is the half that matters here.
   *
   * The exception is the first row of the page: deferring an avatar that is
   * already in view just moves its request later and pushes out the largest
   * paint. See components/continue-listening.tsx.
   */
  priority = false,
}: {
  name: string;
  src?: string | null;
  className?: string;
  priority?: boolean;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={pictureSrc(src)}
        alt=""
        loading={priority ? "eager" : "lazy"}
        // Off the main thread either way: nothing here is waiting on the
        // decode, and on a phone a batch of them in one frame is visible.
        decoding="async"
        className={`object-cover ${className}`}
        // If it can't be fetched it is redrawn as the initials below
        // (lib/picture-fallback.ts), not left as a hole.
        {...{ [INITIALS_ATTR]: initials(name) }}
      />
    );
  }

  return (
    // Hidden from VoiceOver, like the photo above with its empty alt: every
    // place this is drawn prints the name beside it, so labelling the picture
    // too had the name read out twice.
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={className}
      // Guards against a parent flex container squashing it.
      preserveAspectRatio="xMidYMid slice"
    >
      {/* No ring: this is drawn round and square (a tile in the queue and
          Review), and the shape is the caller's. */}
      <rect width="100" height="100" fill="var(--color-surface-2)" />
      <text
        x="50"
        y="50"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="40"
        fontWeight="600"
        letterSpacing="1"
        fill="var(--color-accent)"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {initials(name)}
      </text>
    </svg>
  );
}
