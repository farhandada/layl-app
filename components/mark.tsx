/**
 * The app mark: a mihrab, the pointed niche a reciter stands in, as one open
 * arch. Same geometry as the home-screen icon, which is drawn by
 * scripts/build-icons.ts — the numbers below are that file's constants at a
 * hundred times scale, so a change to one wants the same change to the other.
 *
 * A stroked centreline rather than a filled ring, because SVG will happily
 * describe the shape with a single path that way, and because `currentColor`
 * then lets a caller colour it like any other glyph. The two arcs are struck
 * from different centres — that is what puts a point at the top instead of the
 * dome that read as a lowercase "n".
 */
export default function Mark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={7.5}
      aria-hidden="true"
    >
      <path d="M30.75 78 V50 A27.32 27.32 0 0 1 50 23.9 A27.32 27.32 0 0 1 69.25 50 V78" />
    </svg>
  );
}
