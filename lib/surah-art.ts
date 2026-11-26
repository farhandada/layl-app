/**
 * The surah's tile, for a recitation with no cover and a reciter with no
 * photo (scripts/build-surah-art.ts): the owner's pick over the initials,
 * Nov 2026. Static and public, so it needs no signature — and imports
 * nothing, so the player in the browser can use it (lib/artwork-url.ts
 * reaches storage and the database).
 */
export function surahArtUrl(
  surahNumber: number | null | undefined,
  /**
   * The copy with the name above the middle, for a shelf card, whose bottom
   * corners hold the reciter's face and the play button. Everywhere else
   * the name sits in the middle.
   */
  lifted = false,
): string | null {
  if (!surahNumber || surahNumber < 1 || surahNumber > 114) return null;
  return `/surah-art/${lifted ? "shelf/" : ""}${surahNumber}.jpg`;
}

/**
 * One address for a recitation's picture, in the order components/track-art.tsx
 * draws it: its cover, else its reciter's photo, else the surah's tile. For
 * the places that lay several out as one tile (Library's Favorites and
 * playlist covers), where the component's own box is no use.
 */
export function trackArtUrl(track: {
  coverUrl?: string | null;
  reciterPhotoUrl?: string | null;
  surahNumber?: number | null;
}): string | null {
  return track.coverUrl ?? track.reciterPhotoUrl ?? surahArtUrl(track.surahNumber);
}
