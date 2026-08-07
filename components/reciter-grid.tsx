import Link from "next/link";
import ReciterAvatar from "@/components/reciter-avatar";
import type { ReciterSummary } from "@/lib/types";

export default function ReciterGrid({
  reciters,
}: {
  reciters: ReciterSummary[];
}) {
  if (reciters.length === 0) {
    return (
      <p className="px-1 py-8 text-sm text-muted">
        No reciters yet — add one from the{" "}
        <Link href="/admin" className="text-accent underline">
          Add
        </Link>{" "}
        tab, or run the seed script.
      </p>
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {reciters.map((reciter) => (
        <li key={reciter.id}>
          <Link
            href={`/reciter/${reciter.id}`}
            className="group flex flex-col items-center gap-3 rounded-xl p-3 transition hover:bg-surface-2/50"
          >
            <ReciterAvatar
              name={reciter.name}
              src={reciter.photoUrl}
              className="aspect-square w-full rounded-full shadow-lg"
            />

            <div className="w-full text-center">
              <p className="truncate text-sm font-medium">{reciter.name}</p>
              <p className="text-xs text-muted">
                {reciter.trackCount}{" "}
                {reciter.trackCount === 1 ? "recitation" : "recitations"}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
