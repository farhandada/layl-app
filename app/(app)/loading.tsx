import {
  Skeleton,
  SkeletonHeading,
  SkeletonPage,
  SkeletonRows,
  SkeletonStrip,
} from "@/components/skeleton";

/** Home. Also the fallback for any route in the group without its own. */
export default function HomeLoading() {
  return (
    <SkeletonPage>
      <div className="mb-7 flex items-center justify-between gap-3">
        <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-4 w-28" />
        </div>
        <Skeleton className="h-12 w-40 rounded-full" />
      </div>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-56" />
        <SkeletonStrip />
      </section>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-52" />
        <div className="rounded-xl border border-border px-2">
          <SkeletonRows count={4} />
        </div>
      </section>
    </SkeletonPage>
  );
}
