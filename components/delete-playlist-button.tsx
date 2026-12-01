"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";

/**
 * Deletes a playlist, asked first in a sheet.
 *
 * Was a 38px trash icon that turned into an inline "Delete / Cancel" pair
 * about 32px tall — under the 48px this app holds every target to, and an
 * anchored inline confirm where the rest of the app asks in a bottom sheet.
 */
export default function DeletePlaylistButton({
  playlistId,
  name,
}: {
  playlistId: string;
  name: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/playlists/${playlistId}`, {
      method: "DELETE",
    }).catch(() => null);

    if (res?.ok) {
      router.replace("/library");
      router.refresh();
      return;
    }
    setBusy(false);
    setError("Couldn't delete it. Check your connection and try again.");
  }

  return (
    <>
      <button
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
        aria-label={`Delete playlist ${name}`}
        className="flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-red-400"
      >
        <Trash2 size={18} />
      </button>

      {confirming && (
        <BottomSheet title={`Delete “${name}”?`} busy={busy} onClose={() => setConfirming(false)}>
          <SheetRow
            icon={busy ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
            label={busy ? "Deleting…" : "Delete playlist"}
            hint="The recitations in it stay in your library."
            danger
            disabled={busy}
            onClick={onDelete}
          />
          <SheetRow label="Cancel" disabled={busy} onClick={() => setConfirming(false)} />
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
