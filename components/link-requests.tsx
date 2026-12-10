"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Music2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { DECLINE_REASONS, type DeclineReason } from "@/lib/link-read";
import type { OpenRequest } from "@/lib/link-requests";
import type { ReciterSummary } from "@/lib/types";

/**
 * Requests, at the top of the owner's Add page: the links testers sent that
 * nothing in the library answers yet (lib/link-requests.ts).
 *
 * Add hands the link to the form below it, by the address the form already
 * takes (/admin?url=), so a request is imported by the owner's own import —
 * fetched, checked for recitation, drafted, reviewed — and nothing about it
 * is a second way in. A request leaves this list by itself once its
 * recitation is published; "Not added" is the only thing decided here.
 *
 * Draws nothing when nobody is waiting, which is most days.
 */
export default function LinkRequests({ initial, reciters }: { initial: OpenRequest[]; reciters: ReciterSummary[] }) {
  const [requests, setRequests] = useState(initial);
  // A sent file being added: the owner hears it and names its reciter.
  const [adding, setAdding] = useState<OpenRequest | null>(null);
  const [typed, setTyped] = useState("");
  const [declining, setDeclining] = useState<OpenRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/link-requests", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { requests?: OpenRequest[] };
      if (data.requests) setRequests(data.requests);
    } catch {
      /* offline: the form below still works */
    }
  }, []);
  // The page hands over the list as it stood; asked again only on coming
  // back to it, since an import finishes while the owner is elsewhere.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  async function decline(reason: DeclineReason | null) {
    if (!declining || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/link-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceUrl: declining.sourceUrl, reason }),
      });
      const data = (await res.json().catch(() => null)) as { requests?: OpenRequest[] } | null;
      if (!res.ok || !data?.requests) {
        toast("Couldn't save. Try again.", { failed: true });
        return;
      }
      setRequests(data.requests);
      setDeclining(null);
    } catch {
      toast("Couldn't save. Try again.", { failed: true });
    } finally {
      setBusy(false);
    }
  }

  async function addFile(reciter: { reciterId?: string; reciterName?: string }) {
    if (!adding?.file || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/link-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: adding.file.id, ...reciter }),
      });
      const data = (await res.json().catch(() => null)) as { requests?: OpenRequest[]; error?: string } | null;
      if (data?.requests) setRequests(data.requests);
      if (!res.ok) {
        toast(data?.error ?? "Couldn't add. Try again.", { failed: true });
        return;
      }
      setAdding(null);
      toast("Queued");
      // The queue list under the form is the page's own: read it again.
      router.refresh();
    } catch {
      toast("Couldn't add. Try again.", { failed: true });
    } finally {
      setBusy(false);
    }
  }

  if (requests.length === 0) return null;

  const wanted = typed.trim().toLowerCase();
  const matches = (wanted ? reciters.filter((r) => r.name.toLowerCase().includes(wanted)) : reciters).slice(0, 6);
  const isNew = wanted.length > 0 && !reciters.some((r) => r.name.toLowerCase() === wanted);

  return (
    <section className="mb-7">
      <h2 className="flex items-baseline justify-between text-[13px] font-bold tracking-[0.02em] text-muted">
        Requests <span>{requests.length}</span>
      </h2>
      <ul className="mt-2 divide-y divide-border rounded-[14px] border border-border bg-surface">
        {requests.map((r) => (
          <li key={r.sourceUrl} className="px-3.5 py-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2">
                {r.file ? (
                  <Music2 size={16} aria-hidden className="text-muted" />
                ) : (
                  <Link2 size={16} aria-hidden className="text-muted" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-semibold">{r.label}</span>
                <span className="mt-px block truncate text-[12.5px] text-muted">
                  {who(r.names)}
                  {r.reciter && ` · ${r.reciter}`}
                  {r.file && ` · ${r.file.size}`}
                  {r.progress && (
                    <>
                      {" · "}
                      <span className={r.progress === "failed" ? "text-red-400" : "text-accent"}>
                        {r.progress === "draft" ? "In drafts" : r.progress === "queued" ? "Queued" : "Failed"}
                      </span>
                    </>
                  )}
                </span>
              </span>
            </div>
            {r.progress === "failed" && r.error && (
              <p className="mt-2 line-clamp-2 text-[12.5px] text-muted">{r.error}</p>
            )}
            {r.file?.note && !r.progress && (
              <p className="mt-2 truncate text-[12.5px] text-muted">Reciter: {r.file.note}</p>
            )}
            <div className="mt-2.5 flex gap-2">
              {/* Anything already queued or drafted has had its tap (since
                  Dec 10 2026 a tester's own, as they sent it with a reciter);
                  a failed one is retried from the queue below, where its job is. */}
              {!r.progress && (
                <button
                  type="button"
                  onClick={() => {
                    if (r.file) {
                      setTyped(r.file.note ?? "");
                      setAdding(r);
                      return;
                    }
                    // `n` makes each tap a new address: the form clears its box
                    // after an import or a failed fetch, and a second push to
                    // the address already open would do nothing.
                    router.push(`/admin?url=${encodeURIComponent(r.sourceUrl)}&n=${Date.now()}`);
                  }}
                  className="flex h-11 flex-1 items-center justify-center rounded-full bg-accent text-[14px] font-bold text-black active:scale-[0.99]"
                >
                  Add
                </button>
              )}
              <button
                type="button"
                onClick={() => setDeclining(r)}
                className="flex h-11 flex-1 items-center justify-center rounded-full bg-surface-2 text-[14px] font-bold"
              >
                Not added
              </button>
            </div>
          </li>
        ))}
      </ul>

      {adding?.file && (
        <BottomSheet title={adding.label} busy={busy} onClose={() => setAdding(null)}>
          <div className="px-4 pb-2">
            {/* Plain <audio>: heard here, never routed through Web Audio. */}
            <audio controls preload="none" src={`/api/admin/link-requests/file?id=${adding.file.id}`} className="h-11 w-full" />
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              type="text"
              autoComplete="off"
              autoCorrect="off"
              aria-label="Reciter"
              placeholder="Reciter"
              className="mt-3 h-12 w-full rounded-xl bg-surface-2 px-3.5 text-[16px] outline-none placeholder:text-muted"
            />
          </div>
          {matches.map((r) => (
            <SheetRow key={r.id} label={r.name} disabled={busy} onClick={() => addFile({ reciterId: r.id })} />
          ))}
          {isNew && (
            <SheetRow label={`New reciter: ${typed.trim()}`} disabled={busy} onClick={() => addFile({ reciterName: typed.trim() })} />
          )}
        </BottomSheet>
      )}

      {declining && (
        <BottomSheet title={declining.label} busy={busy} onClose={() => setDeclining(null)}>
          {(Object.keys(DECLINE_REASONS) as DeclineReason[]).map((key) => (
            <SheetRow key={key} label={DECLINE_REASONS[key]} disabled={busy} onClick={() => decline(key)} />
          ))}
          <SheetRow label="No reason" disabled={busy} onClick={() => decline(null)} />
        </BottomSheet>
      )}
    </section>
  );
}

/** Who asked: up to two by name, then how many more. */
function who(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}
