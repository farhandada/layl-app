import SearchClient from "@/components/search-client";
import SurahGrid from "@/components/surah-grid";
import ReciterCircles from "@/components/reciter-circles";
import PrefetchLink from "@/components/prefetch-link";
import { getMostListenedReciters, getReciters, getSurahCounts } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search · Layl" };

export default async function SearchPage() {
  const [surahCounts, reciters, mine] = await Promise.all([
    getSurahCounts().catch(() => null),
    getReciters({ withRecitations: true }).catch(() => []),
    getMostListenedReciters(50).catch(() => []),
  ]);

  // Who you listen to first, then everyone else as the library lists them:
  // the row is a way to a reciter in one tap, and the likeliest one is the
  // one you were listening to.
  const rank = new Map(mine.map((r, i) => [r.id, i]));
  const ordered = [...reciters].sort(
    // A number rather than Infinity: two unranked reciters would subtract
    // to NaN, which a sort comparator must not return.
    (a, b) => (rank.get(a.id) ?? 1_000_000) - (rank.get(b.id) ?? 1_000_000),
  );

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">Search</h1>
      <SearchClient
        reciterRow={
          ordered.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <h2 className="text-sm font-medium tracking-wide text-muted uppercase">Reciters</h2>
                {/* Padded out to a 48px target; the text alone was ~20px tall. */}
                <PrefetchLink
                  href="/reciters"
                  className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
                >
                  See all →
                </PrefetchLink>
              </div>
              <ReciterCircles
                reciters={ordered.map((r) => ({
                  id: r.id,
                  name: r.name,
                  photoUrl: r.photoUrl,
                  caption: `${r.trackCount} ${r.trackCount === 1 ? "recitation" : "recitations"}`,
                }))}
              />
            </section>
          )
        }
        browse={surahCounts && <SurahGrid counts={surahCounts} />}
      />
    </div>
  );
}
