import AdminClient from "@/components/admin-client";
import { getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add recitation · Recitations" };

type Props = { searchParams: Promise<{ reciter?: string }> };

export default async function AdminPage({ searchParams }: Props) {
  const [reciters, { reciter: requested }] = await Promise.all([
    getReciters(),
    searchParams,
  ]);

  // Checked against the list rather than trusted: a link kept from before a
  // reciter was deleted would otherwise seed the picker with an id that isn't
  // in it, which a <select> answers by showing the first option as though it
  // had been chosen. Unknown ids fall back to the ordinary blank form.
  const seeded = requested ? reciters.find((r) => r.id === requested) : undefined;

  return (
    <div className="mx-auto max-w-2xl px-4 pt-6 md:px-8 md:pt-10">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">
        Add a recitation
      </h1>
      <p className="mb-6 text-sm text-muted">
        {seeded ? (
          <>
            For <span className="text-text">{seeded.name}</span>
            {" — change the reciter below if that’s wrong."}
          </>
        ) : (
          "Import from a link, or upload an audio file you already have."
        )}
      </p>

      <AdminClient reciters={reciters} initialReciterId={seeded?.id ?? ""} />
    </div>
  );
}
