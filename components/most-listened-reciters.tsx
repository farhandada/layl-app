import PrefetchLink from "@/components/prefetch-link";
import { listenTime } from "@/lib/listen-time";
import ReciterAvatar from "@/components/reciter-avatar";
import type { MostListenedReciter } from "@/lib/queries";

/**
 * Ranked 1-4 by minutes listened this month — a personal "most played" tier
 * list, distinct from Featured reciters (a random pick from the rest of the
 * library, not a ranking). Resets each month rather than locking
 * in whoever you binged once.
 *
 * First to third wear a medal, gold, silver and bronze, on a filled card (the
 * owner's picks, Nov 26 2026). Twelve other shapes were drawn for this
 * section that day — faces, bars, a collage, a podium among them — and what
 * was wanted was this list as it was, with that one touch.
 */
const MEDALS = ["var(--color-gold)", "var(--color-silver)", "var(--color-bronze)"];

export default function MostListenedReciters({
  reciters,
}: {
  reciters: MostListenedReciter[];
}) {
  if (reciters.length === 0) return null;

  return (
    <ul className="divide-y divide-border/60 overflow-hidden rounded-[14px] bg-surface">
      {reciters.map((reciter, i) => (
        <li key={reciter.id}>
          <PrefetchLink
            href={`/reciter/${reciter.id}`}
            className="flex min-h-16 items-center gap-3 px-3 py-2.5 transition hover:bg-surface-2/40"
          >
            {i < MEDALS.length ? (
              <span
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-[12.5px] font-extrabold text-[#0b1118] tabular-nums"
                style={{
                  background: MEDALS[i],
                  boxShadow: `inset 0 -2px 0 rgba(0,0,0,.18), 0 0 0 2px color-mix(in srgb, ${MEDALS[i]} 28%, transparent)`,
                }}
              >
                {i + 1}
              </span>
            ) : (
              <span className="w-6 shrink-0 text-center text-sm font-semibold tabular-nums text-muted">{i + 1}</span>
            )}
            <ReciterAvatar
              name={reciter.name}
              src={reciter.photoUrl}
              className="aspect-square w-11 shrink-0 rounded-full"
            />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {reciter.name}
            </span>
            <span className="shrink-0 text-xs text-muted">{listenTime(reciter.minutesListened)}</span>
          </PrefetchLink>
        </li>
      ))}
    </ul>
  );
}
