import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * Search's browse screen while its data is on the wire: the title, the field,
 * and the reciters row it opens on (Nov 2026; it opened on recent searches
 * before, and held no data of its own). It exists so the tab doesn't fall
 * back to the home-shaped skeleton one segment up.
 */
export default function SearchLoading() {
  return (
    <SkeletonPage>
      <Skeleton className="mb-5 h-8 w-32" />
      <Skeleton className="mb-6 h-12 w-full rounded-full" />
      <Skeleton className="mx-1 mb-3 h-4 w-20" />
      <div className="-mx-4 flex gap-3.5 overflow-hidden px-4 pt-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="w-26 shrink-0">
            <Skeleton className="aspect-square w-26 rounded-full" />
            <Skeleton className="mt-2 h-3.5 w-4/5" />
            <Skeleton className="mt-1.5 h-3 w-1/2" />
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
