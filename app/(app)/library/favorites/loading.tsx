import FavoritesNight, { NIGHT_CARD } from "@/components/favorites-night";
import BackButton from "@/components/back-button";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";

/**
 * Favorites before its list arrives. The night card and the title never
 * change, so they are drawn as they are; only the covers, the count and the
 * rows wait. In the page's own frame, so nothing moves when it arrives.
 */
export default function FavoritesLoading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className={`h-[196px] ${NIGHT_CARD}`}>
        <FavoritesNight tall heading covers={[]} line={<Skeleton className="mt-1 h-4 w-24" />} />
      </header>
      {/* The row of time, Shuffle and play: its height held so the list doesn't move. */}
      <div className="mt-3 mb-2 h-14" />
      <SkeletonTrackRows count={8} />
    </div>
  );
}
