import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";

export type ReciterCircle = {
  id: string;
  name: string;
  photoUrl: string | null;
  /** The line under the name: minutes, or what was played. */
  caption: string;
};

/**
 * A row of round reciter photos that scrolls sideways, for the account
 * screen's "Top reciters" and "Recently played". Sideways so a short screen
 * shows four and the rest are a swipe away, rather than a ranked list as long
 * as the one Home already has. Bleeds to the right edge so the cut-off fifth
 * says there is more.
 */
export default function ReciterCircles({ reciters }: { reciters: ReciterCircle[] }) {
  return (
    <ul className="-mx-4 flex snap-x scroll-px-4 gap-3.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {reciters.map((r) => (
        <li key={r.id} className="w-26 shrink-0 snap-start">
          <PrefetchLink href={`/reciter/${r.id}`} className="block active:opacity-80">
            <ReciterAvatar
              name={r.name}
              src={r.photoUrl}
              className="aspect-square w-26 rounded-full"
            />
            {/* Two lines rather than an ellipsis: "Abdulbasit Abd…" and "Abu Bakr
                Al Sh…" cut off exactly the family names that tell reciters
                apart. Same rule as the cards in reciter-list.tsx. */}
            <p className="mt-2 line-clamp-2 text-[13px] leading-tight font-semibold break-words">{r.name}</p>
            <p className="truncate text-xs text-muted">{r.caption}</p>
          </PrefetchLink>
        </li>
      ))}
    </ul>
  );
}
