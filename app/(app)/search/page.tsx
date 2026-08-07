import SearchClient from "@/components/search-client";

export const metadata = { title: "Search · Recitations" };

export default function SearchPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 md:px-8 md:pt-10">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">Search</h1>
      <SearchClient />
    </div>
  );
}
