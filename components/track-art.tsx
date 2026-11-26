/* eslint-disable @next/next/no-img-element */
import CoverArt from "@/components/cover-art";
import ReciterAvatar from "@/components/reciter-avatar";
import { surahArtUrl } from "@/lib/surah-art";
import type { PlayerTrack } from "@/lib/types";

/**
 * A recitation's picture, everywhere one is drawn: its own cover, else its
 * reciter's photo, else the surah's name in Arabic (scripts/build-surah-art.ts),
 * else — no surah filed yet — the reciter's initials. The same order the lock
 * screen gets (`artworkUrl` in lib/queries.ts), so the two always match.
 *
 * The surah tile replaced the initials in Nov 2026, at the owner's pick: a
 * player filled with "ME" said whose voice it was, which the line under it
 * already says, and not what was being recited.
 */
export default function TrackArt({
  track,
  className,
  eager = false,
  small = false,
  lifted = false,
}: {
  track: Pick<PlayerTrack, "coverUrl" | "reciterPhotoUrl" | "reciterName" | "surahNumber">;
  /** Size, shape and shadow of the box. */
  className: string;
  eager?: boolean;
  /** Under ~150px: CoverArt's blur, and the surah tile drawn to be read at that size. */
  small?: boolean;
  /** Badges sit on the bottom corners (a shelf card): the surah's name moves up clear of them. */
  lifted?: boolean;
}) {
  if (track.coverUrl) return <CoverArt src={track.coverUrl} eager={eager} small={small} className={className} />;
  if (track.reciterPhotoUrl) {
    return <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} priority={eager} className={className} />;
  }
  const art = surahArtUrl(track.surahNumber, lifted ? "shelf" : small ? "small" : "full");
  if (art) {
    return (
      <img
        src={art}
        alt=""
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        className={`object-cover ${className}`}
      />
    );
  }
  return <ReciterAvatar name={track.reciterName} className={className} />;
}
