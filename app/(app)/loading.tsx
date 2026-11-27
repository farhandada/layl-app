import {
  Skeleton,
  SkeletonHeading,
  SkeletonPage,
  SkeletonStrip,
  SkeletonTiles,
} from "@/components/skeleton";

/**
 * Home. Also the fallback for any route in the group without its own.
 * Measured to app/(app)/page.tsx: header, the night card, the circle row,
 * Also in progress, On repeat.
 */
export default function HomeLoading() {
  return (
    <SkeletonPage>
      <div className="mb-6 flex h-12 items-center gap-3">
        <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
        <div className="flex flex-1 justify-center">
          <Skeleton className="h-4 w-16" />
        </div>
        <span className="w-8 shrink-0" />
      </div>

      {/* The night card (streak line and play pill: 150px as measured),
          then the circle row under it. */}
      <div className="mb-7">
        <Skeleton className="h-[150px] w-full rounded-[22px]" />
        <Skeleton className="mt-2 h-16 w-full rounded-2xl" />
      </div>

      {/* "Also in progress" and its strip. */}
      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-36" />
        <SkeletonStrip />
      </section>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-28" />
        <SkeletonTiles />
      </section>
    </SkeletonPage>
  );
}
