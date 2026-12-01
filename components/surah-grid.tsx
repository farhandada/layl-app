import PrefetchLink from "@/components/prefetch-link";
import SurahOrderFlip from "@/components/surah-order";
import { SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";

/**
 * All 114 surahs, in the Qur'an's order, on the empty Search screen — the
 * place Spotify keeps "Browse all". Search answers "I know what I want";
 * this answers "which surah tonight", then the surah's page answers "by
 * whom". A surah nobody has recorded is still listed, dimmed, so the grid
 * reads as the Qur'an rather than as gaps in the library.
 */
export default function SurahGrid({ counts }: { counts: number[] }) {
  // The count most surahs share (the ten full-Qur'an reciters, today) is
  // left off: "10 recitations" on 104 tiles said nothing 104 times (design
  // review, Nov 2026). A tile says its count only when it differs.
  const usual = mostCommon(counts);
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <h2 className="text-lg font-bold tracking-tight">Surahs</h2>
        <SurahOrderFlip />
      </div>
      {/* Laid out in either order by CSS `order` off <html data-surah-order>
          (globals.css, components/surah-order.tsx): the DOM stays 1 to 114. */}
      <ul className="surah-grid grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {SURAH_NAMES.map((name, i) => {
          const n = i + 1;
          const count = counts[i] ?? 0;
          return (
            <li key={n} style={{ "--asc": n, "--desc": SURAH_NAMES.length + 1 - n } as React.CSSProperties}>
              <PrefetchLink
                href={`/surah/${n}`}
                prefetch={false}
                // Stacked, not in a row: beside the number and the Arabic
                // name, half a phone's width left "Al-Fati…" and wrapped the
                // count onto a third line.
                className={`flex flex-col gap-1 rounded-xl bg-surface px-3.5 py-3 transition active:bg-surface-2 ${
                  count === 0 ? "opacity-45" : ""
                }`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-muted tabular-nums">{n}</span>
                  <span aria-hidden lang="ar" dir="rtl" className="font-arabic text-xl leading-none text-text/85">
                    {SURAH_NAMES_ARABIC[i]}
                  </span>
                </span>
                <span className="truncate text-sm font-semibold">{name}</span>
                {count !== usual && (
                  <span className="text-xs text-muted tabular-nums">
                    {count === 0 ? "None yet" : count === 1 ? "1 recitation" : `${count} recitations`}
                  </span>
                )}
              </PrefetchLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function mostCommon(values: number[]): number | null {
  const tally = new Map<number, number>();
  for (const v of values) tally.set(v, (tally.get(v) ?? 0) + 1);
  let best: number | null = null;
  let bestN = 0;
  for (const [v, n] of tally) if (n > bestN) [best, bestN] = [v, n];
  return best;
}

