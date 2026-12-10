"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { ROLE_LABEL, WANTS_LABEL } from "@/lib/rights-form";
import type { OpenRightsRequest } from "@/lib/rights-requests";

/**
 * "Is this yours?" requests, for the owner, under Add beside the links
 * testers send (components/link-requests.tsx draws the same card). Each says
 * what was asked, who says it is theirs and how to check (their account), and
 * which recitations it matched.
 *
 * Take down unpublishes every recitation cut from that source, after one
 * confirm; Reply opens mail; Done clears it once the credit is fixed or the
 * answer sent.
 */
export default function RightsRequests({ initial }: { initial: OpenRightsRequest[] }) {
  const [requests, setRequests] = useState(initial);
  const [confirming, setConfirming] = useState<OpenRightsRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (requests.length === 0) return null;

  async function act(r: OpenRightsRequest, action: "takedown" | "done") {
    if (busy) return;
    setBusy(true);
    const res = await fetch("/api/admin/rights-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: r.id, action }),
    }).catch(() => null);
    setBusy(false);
    setConfirming(null);
    const body = (await res?.json().catch(() => null)) as { error?: string; count?: number } | null;
    if (!res?.ok) return toast(body?.error ?? "Couldn't save");
    setRequests((rs) => rs.filter((x) => x.id !== r.id));
    toast(action === "takedown" ? `Taken down (${body?.count ?? 0})` : "Done");
  }

  const heading = (r: OpenRightsRequest) => {
    const what = r.tracks[0]?.title ?? "a recitation";
    return r.wants === "takedown" ? `Take down ${what}` : `Change the credit on ${what}`;
  };

  return (
    <section className="mb-7">
      <h2 className="flex items-baseline justify-between text-[13px] font-bold tracking-[0.02em] text-muted">
        Is this yours? <span>{requests.length}</span>
      </h2>
      <ul className="mt-2 divide-y divide-border rounded-[14px] border border-border bg-surface">
        {requests.map((r) => (
          <li key={r.id} className="px-3.5 py-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2">
                <Flag size={16} aria-hidden className="text-muted" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-semibold">{heading(r)}</span>
                <span className="mt-px block truncate text-[12.5px] text-muted">
                  {r.tracks.length === 0
                    ? "No recitation matches"
                    : `${r.tracks[0].reciterName}${r.tracks.length > 1 ? `, ${r.tracks.length} recitations` : ""}`}
                </span>
              </span>
            </div>
            <p className="mt-2 text-[12.5px] break-words text-muted">
              {ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] ?? r.role}: {r.account}
              <br />
              {r.email}
              {r.tracks.length === 0 && r.link && (
                <>
                  <br />
                  {r.link}
                </>
              )}
            </p>
            <div className="mt-2.5 flex gap-2">
              {r.wants === "takedown" && r.tracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirming(r)}
                  className="flex h-11 flex-1 items-center justify-center rounded-full bg-red-500/15 text-[14px] font-bold text-red-400 active:scale-[0.99]"
                >
                  Take down
                </button>
              )}
              <a
                href={`mailto:${r.email}?subject=${encodeURIComponent(`Your recitation on Layl`)}`}
                className="flex h-11 flex-1 items-center justify-center rounded-full bg-surface-2 text-[14px] font-bold"
              >
                Reply
              </a>
              <button
                type="button"
                onClick={() => act(r, "done")}
                disabled={busy}
                className="flex h-11 flex-1 items-center justify-center rounded-full bg-surface-2 text-[14px] font-bold disabled:opacity-50"
              >
                Done
              </button>
            </div>
          </li>
        ))}
      </ul>

      {confirming && (
        <BottomSheet title={`${WANTS_LABEL.takedown}?`} onClose={() => setConfirming(null)}>
          <p className="px-5 pb-3 text-sm text-muted">
            {confirming.tracks.length === 1
              ? `${confirming.tracks[0].title}, ${confirming.tracks[0].reciterName}, leaves the library.`
              : `${confirming.tracks.length} recitations by ${confirming.tracks[0].reciterName} leave the library.`}
          </p>
          <div className="flex gap-2 px-5 pb-2">
            <button
              type="button"
              onClick={() => act(confirming, "takedown")}
              disabled={busy}
              className="min-h-12 flex-1 rounded-xl bg-red-500/15 px-4 text-sm font-semibold text-red-400 transition hover:bg-red-500/25 disabled:opacity-50"
            >
              {busy ? "Taking down…" : "Take down"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              className="min-h-12 rounded-xl px-4 text-sm text-muted transition hover:text-text"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
