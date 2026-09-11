import { Skeleton, SkeletonPage } from "@/components/skeleton";

/**
 * Search holds no data of its own — it is a field that fetches as you type —
 * so this is only ever the blink before the client bundle is running. It
 * exists so the tab doesn't fall back to the home-shaped skeleton one segment
 * up, which would draw a card strip on a page that has never had one.
 */
export default function SearchLoading() {
  return (
    <SkeletonPage>
      <Skeleton className="mb-5 h-8 w-32" />
      <Skeleton className="h-12 w-full rounded-full" />
    </SkeletonPage>
  );
}
