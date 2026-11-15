/**
 * The app mark: a moon in a pointed arch, in one colour.
 *
 * The small sibling of the home-screen icon (public/icons/icon.svg, rendered
 * by scripts/build-icons.ts). It is its own drawing rather than the icon
 * shrunk: at twenty pixels the icon's gradient, water bands and cream outline
 * are noise, so this keeps only the two shapes that survive — the arch as a
 * band and the moon as a disc. A change to the idea wants making in both.
 *
 * Filled with `currentColor`, so a caller colours and sizes it like any glyph.
 * One path, two subpaths: the arch is traced round its outside and back along
 * its inside, which is what leaves it open at the foot.
 */
export default function Mark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M23 80V50C23 34 38.5 24 50 11.5C61.5 24 77 34 77 50V80H69.5V50C69.5 38.5 58.5 30.5 50 21.5C41.5 30.5 30.5 38.5 30.5 50V80ZM39 54a11 11 0 1 0 22 0a11 11 0 1 0 -22 0Z" />
    </svg>
  );
}
