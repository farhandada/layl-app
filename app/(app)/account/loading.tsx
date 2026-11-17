import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * The account screen's shape, so the tap from the avatar commits at once —
 * without this the group's fallback would draw Home's skeleton here.
 */
export default function AccountLoading() {
  return (
    <SkeletonPage>
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 mt-12 flex flex-col items-center gap-3">
          <Skeleton className="h-24 w-24 rounded-full" />
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-6 w-48 rounded-full" />
        </div>
        <div className="mb-10 grid grid-cols-3 gap-2">
          <Skeleton className="h-[76px] rounded-xl" />
          <Skeleton className="h-[76px] rounded-xl" />
          <Skeleton className="h-[76px] rounded-xl" />
        </div>
        <Skeleton className="mb-3 h-5 w-28" />
        <Skeleton className="mb-3 h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </SkeletonPage>
  );
}
