"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus } from "lucide-react";

/**
 * Makes a playlist and opens it.
 *
 * No name is asked for. Having to think of one before you've put anything in it
 * is backwards — the playlist gets a generated name, and the title on its own
 * page is editable in place, so naming happens whenever it becomes obvious what
 * the thing actually is.
 */
/**
 * Makes a playlist and opens it, for any button that offers to: Library's +
 * and its "New playlist" tile share this, so they can't come to do it two
 * ways.
 */
export function useNewPlaylist(): { create: () => void; busy: boolean; error: string | null } {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (busy) return;
    setBusy(true);
    setError(null);

    const res = await fetch("/api/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);

    if (!res?.ok) {
      setBusy(false);
      setError("Couldn't create a playlist.");
      return;
    }

    const { playlist } = await res.json();
    // Straight into it, the way Spotify does: the new playlist is the thing you
    // wanted, so land on it rather than back on a list.
    router.push(`/library/${playlist.id}`);
    // And drop the router's kept Library, or Back drew it without this one.
    router.refresh();
  }

  return { create: () => void create(), busy, error };
}

export default function NewPlaylistButton({ compact = false }: { compact?: boolean }) {
  const { create, busy, error } = useNewPlaylist();

  if (compact) {
    // Library's header, top right, where Spotify keeps its +: a full-width
    // "New playlist" bar was the biggest thing on the screen (design review,
    // Nov 2026) for something done once a month.
    return (
      <button
        type="button"
        onClick={create}
        disabled={busy}
        aria-label={error ?? "New playlist"}
        className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-50 ${
          error ? "text-red-400" : "text-text"
        }`}
      >
        {busy ? <Loader2 size={22} className="animate-spin" /> : <Plus size={24} />}
      </button>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={create}
        disabled={busy}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-surface-2 px-4 text-sm font-medium transition hover:bg-surface-2/70 disabled:opacity-50 sm:w-auto"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
        New playlist
      </button>
      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
    </div>
  );
}
