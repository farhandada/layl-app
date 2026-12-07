import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * Library as components/library-list.tsx lays it out: the header, the
 * Favorites card, a three-column grid of playlist covers.
 */
export default function LibraryLoading() {
  return (
    <SkeletonPage>
      <div className="mb-5 flex items-center gap-3">
        <Skeleton className="h-8 w-8 rounded-full" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-[156px] w-full rounded-[22px]" />
      <Skeleton className="mt-9 mb-4 h-5 w-24" />
      <div className="grid grid-cols-3 gap-2.5">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="aspect-square w-full rounded-xl" />
        ))}
      </div>
    </SkeletonPage>
  );
}
