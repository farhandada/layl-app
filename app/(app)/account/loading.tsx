import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * The account screen's shape, so the tap from the avatar commits at once —
 * without this the group's fallback would draw Home's skeleton here.
 */
export default function AccountLoading() {
  return (
    <SkeletonPage>
      <div className="mx-auto max-w-2xl">
        <div className="mt-14 mb-8 flex items-end gap-4">
          <Skeleton className="h-28 w-28 rounded-full" />
          <div className="flex-1 pb-1">
            <Skeleton className="mb-2 h-9 w-40" />
            <Skeleton className="h-4 w-52" />
          </div>
        </div>
        <Skeleton className="mb-3 h-6 w-56" />
        <div className="mb-8 flex gap-3.5">
          <Skeleton className="h-26 w-26 rounded-full" />
          <Skeleton className="h-26 w-26 rounded-full" />
          <Skeleton className="h-26 w-26 rounded-full" />
        </div>
        <Skeleton className="mb-3 h-6 w-36" />
        <Skeleton className="mb-3 h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </SkeletonPage>
  );
}
