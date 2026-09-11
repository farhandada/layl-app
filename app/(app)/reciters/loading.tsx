import { Skeleton, SkeletonPage, SkeletonRows } from "@/components/skeleton";

export default function RecitersLoading() {
  return (
    <SkeletonPage>
      <div className="mb-4 space-y-1.5">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-56" />
      </div>
      {/* The filter is the first thing here and the first thing tapped. */}
      <Skeleton className="mb-3 h-12 w-full rounded-full" />
      <SkeletonRows count={8} />
    </SkeletonPage>
  );
}
