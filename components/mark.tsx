/**
 * The app mark: a moon setting into water, in one colour.
 *
 * The small sibling of the home-screen icon (public/icons/icon.svg, rendered
 * by scripts/build-icons.ts). It is its own drawing rather than the icon
 * shrunk: the icon's three bands are three greens, which one colour cannot
 * say, so here the water is two bars narrowing below a half disc — the same
 * picture with nothing but shape to carry it. A change to the idea wants
 * making in both.
 *
 * Filled with `currentColor`, so a caller colours and sizes it like any glyph.
 */
export default function Mark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M34 54A20 20 0 1 1 66 54ZM16 59h68v7h-68ZM28 71h44v7h-44Z" />
    </svg>
  );
}
