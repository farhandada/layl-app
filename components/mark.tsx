/**
 * The app mark in one colour: the full moon with its face.
 *
 * The small sibling of the home-screen icon (public/icons/icon.svg, written by
 * scripts/build-icon-svg.ts). Since Nov 30 2026 the icon is the moon alone,
 * and so is this: the owner dropped لَيْل from the icon, and asked whether this
 * should follow said "up to u". It follows, so the app has one mark and not
 * two. Until then the word was a hole cut out of the moon here.
 *
 * The seas and craters are the icon's own, at the icon's own places, scaled
 * from its r33 moon to this r48 one. They are thinned rather than cut right
 * through: drawn as full holes at the 20px this is shown at, the moon read as
 * a biscuit; at 0.45 it reads as the icon's soft face. No blur, which would be
 * lost at this size anyway. A change to the idea wants making in both.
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
        <g transform="translate(50 50) scale(1.4545) translate(-50 -50)" fill="#000" opacity="0.45">
          <ellipse cx="40" cy="38" rx="11" ry="9" />
          <ellipse cx="57" cy="47" rx="9" ry="11" />
          <ellipse cx="44" cy="62" rx="8" ry="6" />
          <ellipse cx="64" cy="66" rx="6" ry="5" />
          <circle cx="30" cy="54" r="3" />
          <circle cx="56" cy="27" r="2.6" />
          <circle cx="70" cy="40" r="2.2" />
          <circle cx="52" cy="73" r="2.4" />
        </g>
      </mask>
      <circle cx="50" cy="50" r="48" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}
