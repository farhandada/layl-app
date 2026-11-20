import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * Library as components/library-list.tsx lays it out: the header, two chips,
 * the sort, then rows of 56px pictures.
 */
export default function LibraryLoading() {
  return (
    <SkeletonPage>
      <div className="mb-8 flex items-center gap-3">
        <Skeleton className="h-8 w-8 rounded-full" />
        <Skeleton className="h-8 w-40" />
      </div>
      <div className="mb-3 flex gap-2">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
      </div>
      <Skeleton className="my-4 mb-5 h-4 w-24" />
      <div className="divide-y divide-border/60">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-2 py-3">
            <Skeleton className={`h-14 w-14 shrink-0 ${i === 0 ? "" : "rounded-full"}`} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
