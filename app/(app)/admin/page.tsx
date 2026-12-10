import AdminClient from "@/components/admin-client";
import LinkRequests from "@/components/link-requests";
import RightsRequests from "@/components/rights-requests";
import { openRightsRequests } from "@/lib/rights-requests";
import { openRequests, tellAdded } from "@/lib/link-requests";
import StorageLine from "@/components/storage-line";
import { getReciters } from "@/lib/queries";
import { storageQuotaBytes, storageUsedBytes } from "@/lib/storage";
import { shouldQueueWork } from "@/lib/detect-audio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add recitation · Layl" };

type Props = { searchParams: Promise<{ reciter?: string; url?: string; n?: string }> };

export default async function AdminPage({ searchParams }: Props) {
  const [reciters, { reciter: requested, url: shared, n: tap }, usedBytes, queueMode, requests, rights] = await Promise.all([
    getReciters(),
    searchParams,
    // A failed read must not cost the form: the line simply isn't drawn.
    storageUsedBytes().catch(() => BigInt(0)),
    shouldQueueWork(),
    // Anyone whose link was published since they were last told is told
    // first (the Mac's worker has no notification keys), then what still
    // waits is listed. Neither may cost the form.
    tellAdded()
      .catch((err) => console.error("link-requests: telling failed", err))
      .then(() => openRequests())
      .catch(() => []),
    // "Is this yours?" (lib/rights-requests.ts); never costs the form either.
    openRightsRequests().catch(() => []),
  ]);

  // Checked against the list rather than trusted: a link kept from before a
  // reciter was deleted would otherwise seed the picker with an id that isn't
  // in it, which a <select> answers by showing the first option as though it
  // had been chosen. Unknown ids fall back to the ordinary blank form.
  const seeded = requested ? reciters.find((r) => r.id === requested) : undefined;

  // Only something shaped like a link is passed on; the form validates the
  // site itself when it fetches, exactly as it does for a paste.
  const initialUrl = shared && /^https?:\/\/\S{1,500}$/i.test(shared.trim()) ? shared.trim() : "";

  return (
    <div className="mx-auto max-w-2xl px-4 pt-4 md:px-8 md:pt-10">
            <h1 className={`${seeded ? "mb-1" : "mb-6"} text-2xl font-semibold tracking-tight`}>
        Add a recitation
      </h1>
      {/* The tabs say link or file; a subtitle saying it too was noise. */}
      {seeded && (
        <p className="mb-6 text-sm text-muted">
          For <span className="text-text">{seeded.name}</span>
        </p>
      )}

      {/* Links testers sent; nothing is drawn when none wait. */}
      <RightsRequests initial={rights} />
      <LinkRequests initial={requests} reciters={reciters} />

      <AdminClient
        // A request's Add comes here by address (?url=) from this same page,
        // and the form reads its link once, on mounting: keyed so it mounts.
        // `n` is the tap (components/link-requests.tsx): the same request
        // tapped again mounts it again.
        key={`${initialUrl}:${tap ?? ""}`}
        reciters={reciters}
        initialReciterId={seeded?.id ?? ""}
        queueMode={queueMode}
        initialUrl={initialUrl}
      />

      <StorageLine
        usedBytes={Number(usedBytes)}
        quotaBytes={Number(storageQuotaBytes())}
      />
    </div>
  );
}
