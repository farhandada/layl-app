"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { removeAllDownloads } from "@/lib/downloads";
import { forgetLastPerson } from "@/lib/forget-pages";

/**
 * Privacy → Delete my data, for a tester: removes their account and
 * everything kept under it (app/api/account/delete), then what this phone
 * holds for them — saved pages, the queue, recent searches and downloads —
 * and lands on the sign-in screen with a full load, as signing out does.
 *
 * Asked first, in a sheet, and the row says what goes: it can't be undone,
 * and their code stops working with it.
 */
export default function DeleteMyData({ className }: { className?: string }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/account/delete", { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      setError("Couldn't delete it. Check your connection and try again.");
      return;
    }
    await removeAllDownloads().catch(() => {});
    await forgetLastPerson();
    window.location.replace("/login");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={className}
      >
        Delete my data
      </button>
      {asking && (
        <BottomSheet title="Delete your data?" onClose={() => !busy && setAsking(false)}>
          <SheetRow
            icon={busy ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
            label={busy ? "Deleting…" : "Delete everything"}
            hint="Your account, listening, favorites, playlists and feedback. Can't be undone."
            danger
            disabled={busy}
            onClick={remove}
          />
          <SheetRow label="Cancel" disabled={busy} onClick={() => setAsking(false)} />
          {error && (
            <p role="status" className="px-5 pb-2 text-xs text-red-400">
              {error}
            </p>
          )}
        </BottomSheet>
      )}
    </>
  );
}
