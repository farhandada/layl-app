import { Skeleton } from "@/components/skeleton";

export default function AdminLoading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto max-w-2xl px-4 pt-4 md:px-8 md:pt-10"
    >
      <Skeleton className="mb-1 h-8 w-64" />
      <Skeleton className="mb-8 h-4 w-72" />
      <div className="space-y-4">
        <Skeleton className="h-12 w-full rounded-full" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-12 w-40 rounded-full" />
      </div>
    </div>
  );
}
