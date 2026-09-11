import { Skeleton, SkeletonHeading, SkeletonPage, SkeletonRows } from "@/components/skeleton";

export default function LibraryLoading() {
  return (
    <SkeletonPage>
      <Skeleton className="mb-8 h-8 w-40" />
      <section className="mb-10">
        <SkeletonHeading width="w-44" />
        <SkeletonRows count={5} />
      </section>
    </SkeletonPage>
  );
}
