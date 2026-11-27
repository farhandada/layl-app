import { Heart } from "lucide-react";
import BackButton from "@/components/back-button";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";

/**
 * Favorites before its list arrives. The tile and the title never change,
 * so they are drawn as they are; only the count and the rows wait. In the
 * page's own frame (back button at 4, tile at 56), which the old one, with
 * no room for Back, missed by 40px.
 */
export default function FavoritesLoading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent-soft text-black shadow-2xl sm:h-44 sm:w-44">
          <Heart size={48} fill="currentColor" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Favorites</h1>
          <Skeleton className="mx-auto mt-2 h-5 w-24 sm:mx-0" />
        </div>
      </header>
      <SkeletonTrackRows count={8} />
    </div>
  );
}
