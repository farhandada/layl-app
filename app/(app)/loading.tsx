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
      <div className="mb-6 flex items-center gap-3">
        <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
        <div className="flex-1">
          <Skeleton className="h-4 w-28" />
        </div>
        <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
      </div>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-56" />
        {/* The resume card: an 88px cover inside 12px of padding. */}
        <Skeleton className="h-[112px] w-full rounded-2xl" />
        <div className="mt-4">
          <SkeletonStrip />
        </div>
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
