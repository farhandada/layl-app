import BackButton from "@/components/back-button";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";

/** A playlist, in the page's own frame: back button at 4, cover at 56. */
export default function PlaylistLoading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <Skeleton className="h-36 w-36 shrink-0 rounded-xl sm:h-44 sm:w-44" />
        <div className="w-full min-w-0 flex-1 space-y-2">
          <Skeleton className="mx-auto h-9 w-48 sm:mx-0" />
          <Skeleton className="mx-auto h-4 w-32 sm:mx-0" />
        </div>
      </header>
      <SkeletonTrackRows count={8} />
    </div>
  );
}
