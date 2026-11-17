import { Skeleton, SkeletonHeading, SkeletonPage, SkeletonRows } from "@/components/skeleton";

export default function LibraryLoading() {
  return (
    <SkeletonPage>
      <div className="mb-8 flex items-center gap-3">
        <Skeleton className="h-8 w-8 rounded-full" />
        <Skeleton className="h-8 w-40" />
      </div>
      <section className="mb-10">
        <SkeletonHeading width="w-44" />
        <SkeletonRows count={5} />
      </section>
    </SkeletonPage>
  );
}
