import type { ReactNode } from "react";
import { Heart } from "lucide-react";
import { pictureSrc } from "@/lib/picture-src";
import { trackArtUrl } from "@/lib/surah-art";
import type { PlayerTrack } from "@/lib/types";

/**
 * Favorites' night card: the hearted recitations' own pictures fanned at the
 * right, the heart, name and a line under it at the bottom left. Drawn once
 * for Library's tile and for the top of the Favorites page (`tall`), which
 * is that tile opened (the owner's pick, 1 of
 * mockups/favorites-requests/fav-board.png, Dec 14 2026), so the two can't
 * drift apart.
 */
export const NIGHT_CARD =
  "relative overflow-hidden rounded-[22px] border border-[#1c2b3a] bg-[linear-gradient(180deg,#0c1e33_0%,#0a1524_100%)]";

/** Up to four different pictures among the favorites, first hearted first. */
export function favoriteCovers(tracks: PlayerTrack[]): string[] {
  return [...new Set(tracks.flatMap((t) => trackArtUrl(t) ?? []))].slice(0, 4);
}

export default function FavoritesNight({
  covers,
  line,
  tall = false,
  heading = false,
}: {
  covers: string[];
  /** Under the name: the count, or whatever stands in for it. */
  line?: ReactNode;
  /** The page's size: bigger covers and name. */
  tall?: boolean;
  /** The name is the page's <h1>. */
  heading?: boolean;
}) {
  const mid = (covers.length - 1) / 2;
  const side = tall ? 124 : 104;
  const Name = heading ? "h1" : "p";
  return (
    <>
      <div
        aria-hidden
        className={`absolute inset-y-0 right-0 flex items-center justify-end pr-3 [mask-image:linear-gradient(to_right,transparent,black_35%)] ${tall ? "w-[62%]" : "w-[58%]"}`}
      >
        {covers.map((src, i) => (
          <img
            key={src}
            src={pictureSrc(src)}
            alt=""
            className="rounded-xl object-cover shadow-[0_8px_18px_rgba(0,0,0,0.5)]"
            style={{
              width: side,
              height: side,
              marginLeft: i === 0 ? 0 : tall ? -78 : -64,
              zIndex: i,
              transform: `rotate(${(i - mid) * 4}deg)`,
            }}
          />
        ))}
      </div>
      <div className={`absolute left-4 ${tall ? "bottom-4" : "bottom-3.5"}`}>
        <Heart size={22} fill="currentColor" aria-hidden className="mb-2 text-accent" />
        <Name className={`font-extrabold tracking-tight ${tall ? "text-[26px]" : "text-[22px]"}`}>Favorites</Name>
        {line && <div className="text-[13.5px] text-[#c0c9d3] tabular-nums">{line}</div>}
      </div>
    </>
  );
}
