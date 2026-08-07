import AdminClient from "@/components/admin-client";
import { getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add recitation · Recitations" };

export default async function AdminPage() {
  const reciters = await getReciters();

  return (
    <div className="mx-auto max-w-2xl px-4 pt-6 md:px-8 md:pt-10">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">
        Add a recitation
      </h1>
      <p className="mb-6 text-sm text-muted">
        Import from a link, or upload an audio file you already have.
      </p>

      <AdminClient reciters={reciters} />
    </div>
  );
}
