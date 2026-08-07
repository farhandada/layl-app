"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";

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

  async function onDelete() {
    setBusy(true);
    const res = await fetch(`/api/playlists/${playlistId}`, {
      method: "DELETE",
    }).catch(() => null);

    if (res?.ok) {
      router.replace("/library");
      router.refresh();
      return;
    }
    setBusy(false);
    setConfirming(false);
  }

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        aria-label={`Delete playlist ${name}`}
        className="rounded-full p-2.5 text-muted transition hover:text-red-400"
      >
        <Trash2 size={18} />
      </button>
    );
  }

  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-muted">Delete “{name}”?</span>
      <button
        onClick={onDelete}
        disabled={busy}
        className="rounded-full bg-red-500/15 px-3 py-1.5 font-medium text-red-400 transition hover:bg-red-500/25 disabled:opacity-50"
      >
        {busy ? "Deleting…" : "Delete"}
      </button>
      <button
        onClick={() => setConfirming(false)}
        className="rounded-full px-2 py-1.5 text-muted transition hover:text-text"
      >
        Cancel
      </button>
    </span>
  );
}
