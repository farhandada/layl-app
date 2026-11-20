import {
  Skeleton,
  SkeletonHeading,
  SkeletonPage,
  SkeletonRows,
  SkeletonTiles,
} from "@/components/skeleton";

/**
 * Home. Also the fallback for any route in the group without its own.
 * Measured to app/(app)/page.tsx — header, the streak line, the grid, then
 * Recently added — and drawn again as the launch screen by
 * scripts/build-splash.ts, which carries the same numbers.
 */
export default function HomeLoading() {
  return (
    <SkeletonPage>
      <div className="mb-6 flex h-12 items-center gap-3">
        <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
        <div className="flex flex-1 justify-center">
          <Skeleton className="h-4 w-16" />
        </div>
        <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
      </div>

      <Skeleton className="mb-7 h-14 w-full rounded-2xl" />

      <section className="mb-8 md:mb-10">
        <SkeletonTiles />
      </section>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-36" />
        <SkeletonRows count={4} />
      </section>
    </SkeletonPage>
  );
}
