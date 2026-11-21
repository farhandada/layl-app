import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * Library as components/library-list.tsx lays it out: the header, the
 * Favorites banner, a row of playlist covers, a row of faces.
 */
export default function LibraryLoading() {
  return (
    <SkeletonPage>
      <div className="mb-5 flex items-center gap-3">
        <Skeleton className="h-8 w-8 rounded-full" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-24 w-full rounded-2xl" />
      <Skeleton className="mt-10 mb-4 h-5 w-24" />
      <div className="flex gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-28 w-28 shrink-0 rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-16 mb-4 h-5 w-24" />
      <div className="grid grid-cols-4 gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="mx-auto h-[70px] w-[70px] rounded-full" />
        ))}
      </div>
    </SkeletonPage>
  );
}
