import AdminClient from "@/components/admin-client";
import StorageLine from "@/components/storage-line";
import { getReciters } from "@/lib/queries";
import { storageQuotaBytes, storageUsedBytes } from "@/lib/storage";
import { shouldQueueWork } from "@/lib/detect-audio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add recitation · Layl" };

type Props = { searchParams: Promise<{ reciter?: string; url?: string }> };

export default async function AdminPage({ searchParams }: Props) {
  const [reciters, { reciter: requested, url: shared }, usedBytes, queueMode] = await Promise.all([
    getReciters(),
    searchParams,
    // A failed read must not cost the form: the line simply isn't drawn.
    storageUsedBytes().catch(() => BigInt(0)),
    shouldQueueWork(),
  ]);

  // Checked against the list rather than trusted: a link kept from before a
  // reciter was deleted would otherwise seed the picker with an id that isn't
  // in it, which a <select> answers by showing the first option as though it
  // had been chosen. Unknown ids fall back to the ordinary blank form.
  const seeded = requested ? reciters.find((r) => r.id === requested) : undefined;

  return (
    <div className="mx-auto max-w-2xl px-4 pt-4 md:px-8 md:pt-10">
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

      <AdminClient
        reciters={reciters}
        initialReciterId={seeded?.id ?? ""}
        queueMode={queueMode}
        // Only something shaped like a link is passed on; the form validates
        // the site itself when it fetches, exactly as it does for a paste.
        initialUrl={shared && /^https?:\/\/\S{1,500}$/i.test(shared.trim()) ? shared.trim() : ""}
      />

      <StorageLine
        usedBytes={Number(usedBytes)}
        quotaBytes={Number(storageQuotaBytes())}
      />
    </div>
  );
}
