import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import type { MostListenedReciter } from "@/lib/queries";

/**
 * Ranked 1-4 by minutes listened this month — a personal "most played" tier
 * list, distinct from Featured reciters (which ranks by library completeness,
 * not by what you actually listen to). Resets each month rather than locking
 * in whoever you binged once.
 */
export default function MostListenedReciters({
  reciters,
}: {
  reciters: MostListenedReciter[];
}) {
  if (reciters.length === 0) return null;

  return (
    <ul className="divide-y divide-border/60 rounded-xl border border-border">
      {reciters.map((reciter, i) => (
        <li key={reciter.id}>
          <PrefetchLink
            href={`/reciter/${reciter.id}`}
            className="flex min-h-12 items-center gap-3 px-3 py-2.5 transition hover:bg-surface-2/40"
          >
            <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-muted">
              {i + 1}
            </span>
            <ReciterAvatar
              name={reciter.name}
              src={reciter.photoUrl}
              className="aspect-square w-11 shrink-0 rounded-full"
            />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {reciter.name}
            </span>
            <span className="shrink-0 text-xs text-muted">{reciter.minutesListened} min</span>
          </PrefetchLink>
        </li>
      ))}
    </ul>
  );
}
