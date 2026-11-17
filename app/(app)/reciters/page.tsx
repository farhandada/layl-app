import RecitersBrowser from "@/components/reciters-browser";
import { getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reciters · Layl" };

export default async function RecitersPage() {
  const reciters = await getReciters({ withRecitations: true });

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Reciters</h1>
        <p className="mt-1 text-sm text-muted">
          {reciters.length} {reciters.length === 1 ? "reciter" : "reciters"} in
          your library
        </p>
      </header>

      <RecitersBrowser reciters={reciters} />
    </div>
  );
}
