import SearchClient from "@/components/search-client";
import SurahGrid from "@/components/surah-grid";
import { getSurahCounts } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search · Layl" };

export default async function SearchPage() {
  // The empty screen is recents, then the surah grid. The hint sentence that
  // stood in for both ("Try …, or a surah number like 36") went in Nov 2026:
  // the grid shows what can be found, and the app's copy is labels, not
  // instructions.
  const surahCounts = await getSurahCounts().catch(() => null);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">Search</h1>
      <SearchClient
        browse={surahCounts && <SurahGrid counts={surahCounts} />}
      />
    </div>
  );
}
