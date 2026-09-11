import { Skeleton, SkeletonPage, SkeletonRows } from "@/components/skeleton";

export default function ReciterLoading() {
  return (
    <SkeletonPage>
      <header className="mb-8 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <Skeleton className="h-36 w-36 shrink-0 rounded-full sm:h-44 sm:w-44" />
        <div className="w-full min-w-0 flex-1 space-y-2">
          <Skeleton className="mx-auto h-9 w-56 sm:mx-0" />
          <Skeleton className="mx-auto h-4 w-40 sm:mx-0" />
        </div>
      </header>
      <SkeletonRows count={8} />
    </SkeletonPage>
  );
}
