/* eslint-disable @next/next/no-img-element */
import { pictureSrc } from "@/lib/picture-src";

/**
 * A track's cover, shown whole.
 *
 * Most covers are a video's 16:9 thumbnail, and cropped to a square they lost
 * both ends of their own lettering ("eautiful uran ecitation"). So the whole
 * picture is drawn over a blurred copy of itself filling the box — YouTube
 * Music's answer to the same shape. A square cover fills the box either way.
 *
 * Only for boxes big enough to read: at list-row size (44px) a crop is fine
 * and the blur would be mud.
 */
export default function CoverArt({
  src,
  className = "",
  eager = false,
  small = false,
}: {
  src: string;
  /** Size, shape and shadow of the box. */
  className?: string;
  eager?: boolean;
  /**
   * Under ~150px. A blur is measured in pixels, not in proportion, so the
   * 40px that gives the full-screen cover its glow averaged an 88px card's
   * fill down to flat grey.
   */
  small?: boolean;
}) {
  const loading = eager ? "eager" : "lazy";
  // This site's address, not the bucket's (lib/picture-src.ts).
  const at = pictureSrc(src);
  return (
    <div className={`relative overflow-hidden bg-surface-2 ${className}`}>
      <img
        src={at}
        alt=""
        aria-hidden
        loading={loading}
        decoding="async"
        // The large one on a layer of its own (will-change), so the blur is
        // drawn once, not again on each frame a sheet moves near it: with
        // the reciter band's blur under the rising player, WebKit froze
        // 75-140ms frames on every opening (`pnpm test:motion`, Nov 30
        // 2026), none with this. Not the small ones: a list of rows would
        // be a layer each.
        className={`absolute inset-0 h-full w-full scale-125 object-cover opacity-70 saturate-150 ${small ? "blur-md" : "blur-2xl will-change-transform"}`}
      />
      <img
        src={at}
        alt=""
        loading={loading}
        decoding="async"
        className="relative h-full w-full object-contain"
      />
    </div>
  );
}
