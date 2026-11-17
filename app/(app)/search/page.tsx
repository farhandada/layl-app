import SearchClient from "@/components/search-client";
import { getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search · Layl" };

export default async function SearchPage() {
  // The hint's example reciter is one this library actually has. It said
  // "Sudais" for months, and there is no Sudais here: the first thing a new
  // person was invited to try came back "Nothing matched".
  const reciters = await getReciters({ withRecitations: true }).catch(() => []);
  const example = [...reciters].sort((a, b) => b.trackCount - a.trackCount)[0]?.name ?? null;

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">Search</h1>
      <SearchClient exampleReciter={example} />
    </div>
  );
}
