/**
 * The app mark in one colour: the moon with لَيْل cut out of it.
 *
 * The small sibling of the home-screen icon (public/icons/icon.svg, written by
 * scripts/build-icon-svg.ts), which since Nov 25 2026 is the word written in
 * the moon. Here the moon is `currentColor` and the word is a hole in it, so
 * the background shows through where the icon has navy ink. Inline SVG uses
 * the page's fonts, and Amiri is preloaded by the root layout, so the word is
 * drawn in the same hand as the icon's. A change to the idea wants making in
 * both.
 *
 * Filled with `currentColor`, so a caller colours and sizes it like any glyph.
 */
import { useId } from "react";

export default function Mark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <mask id={id}>
        <circle cx="50" cy="50" r="48" fill="#fff" />
        <text x="50" y="68" textAnchor="middle" fontFamily="Amiri, serif" fontSize="50" fill="#000">
          لَيْل
        </text>
      </mask>
      <circle cx="50" cy="50" r="48" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}
