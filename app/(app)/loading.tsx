import {
  Skeleton,
  SkeletonHeading,
  SkeletonPage,
  SkeletonStrip,
  SkeletonTiles,
} from "@/components/skeleton";

/**
 * Home. Also the fallback for any route in the group without its own.
 * Measured to app/(app)/page.tsx — header, the streak line, Pick up where you
 * left off, On repeat — and drawn again as the launch screen by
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
        <SkeletonHeading width="w-56" />
        {/* The resume card: 128px as measured — its text column, not the
            88px cover, sets the height. */}
        <Skeleton className="h-32 w-full rounded-2xl" />
        {/* "Also in progress", then its strip. */}
        <Skeleton className="mt-6 h-5 w-28" />
        <div className="mt-3">
          <SkeletonStrip />
        </div>
      </section>

      <section className="mb-8 md:mb-10">
        <SkeletonHeading width="w-28" />
        <SkeletonTiles />
      </section>
    </SkeletonPage>
  );
}
