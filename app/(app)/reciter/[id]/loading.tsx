import BackButton from "@/components/back-button";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";

/**
 * A reciter's page before it arrives, to the page's own measurements at
 * 393px (Nov 27 2026): back button at 4, the 144px photo from 56, the title,
 * name and two lines under it, Follow at 350, Play all and Shuffle at 430,
 * "Popular" at 498 and its rows from 530. It had no room for the back button
 * and a list ~270px too high, so the page jumped as it landed.
 */
export default function ReciterLoading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/" />
      <header className="mb-8 flex flex-col items-center gap-5">
        <Skeleton className="h-36 w-36 rounded-full" />
        <div className="flex w-full flex-col items-center">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="mt-[6px] h-9 w-48" />
          <Skeleton className="mt-[10px] h-4 w-40" />
          <Skeleton className="mt-3 h-4 w-52" />
          <Skeleton className="mt-[18px] h-12 w-[86px] rounded-full" />
        </div>
      </header>
      <div className="flex gap-2">
        <Skeleton className="h-12 w-[105px] rounded-full" />
        <Skeleton className="h-12 w-[107px] rounded-full" />
      </div>
      <Skeleton className="mt-5 mb-1 h-7 w-24" />
      <SkeletonTrackRows count={6} />
    </div>
  );
}
