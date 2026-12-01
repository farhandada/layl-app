"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { nextPlaylistName } from "@/lib/playlist-name";

/**
 * The name a new playlist is given, asked in a sheet with the next free
 * "My Playlist #N" already typed in and selected.
 *
 * Until Nov 2026 nothing was asked: a tap on + made "My Playlist #3" and
 * opened it, on the reasoning that naming a thing before it holds anything is
 * backwards. The owner's words on meeting it: "I didn't even put a name and
 * it creates it" — a stray tap was a playlist, and three stray taps were
 * three of them. This is how Spotify's + does it on a phone: the default is
 * there to accept, typing replaces it, and Cancel makes nothing.
 *
 * A name cleared to nothing is sent as no name, and the server gives the
 * default (app/api/playlists), so there is no way to make one called "".
 */
export function PlaylistNameForm({
  suggested,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  suggested: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(suggested);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit(name.trim());
      }}
      className="space-y-3 px-5 pb-3"
    >
      <input
        autoFocus
        // Selected on arrival, so the first key typed replaces the default
        // instead of adding to it.
        onFocus={(e) => e.currentTarget.select()}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={suggested}
        // "Title", not "name": iOS reads "name" in a field's label and
        // offers "AutoFill Contact" above the keyboard, and autocomplete=off
        // alone did not stop it (Simulator, Nov 2026).
        aria-label="Playlist title"
        name="playlist-title"
        maxLength={100}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
        // 16px: anything smaller and iOS zooms the page when the field is focused.
        className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
      />
      {error && (
        <p role="status" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
      >
        {busy && <Loader2 size={16} className="animate-spin" />}
        Create
      </button>
      <button
        type="button"
        onClick={onCancel}
        disabled={busy}
        className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted disabled:opacity-50"
      >
        Cancel
      </button>
    </form>
  );
}

/**
 * Asks for a name, makes the playlist and opens it, for any button that
 * offers to: Library's +, its "New" beside the heading and its "New playlist"
 * tile share this, so they can't come to do it two ways. `names` are the
 * playlists this account already has, which is what the default is numbered
 * from. Render `sheet` somewhere; `ask` opens it.
 */
export function useNewPlaylist(names: readonly string[]): {
  ask: () => void;
  sheet: React.ReactNode;
} {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(name: string) {
    setBusy(true);
    setError(null);

    const res = await fetch("/api/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(name ? { name } : {}),
    }).catch(() => null);

    if (!res?.ok) {
      setBusy(false);
      setError("Couldn't create it. Check your connection and try again.");
      return;
    }

    const { playlist } = await res.json();
    setBusy(false);
    setOpen(false);
    // Library is redrawn first, while it is still the screen, and the new
    // playlist opened after: Back then finds Library with this one in it.
    // The other way round — push, then refresh, as it was — the refresh
    // landed on the navigation still in flight and it replaced Library in
    // the phone's history instead of being added after it, so Back from a
    // playlist you had just made went to Home (measured: history.length
    // stayed 3 across the +, and 4 after opening the same playlist by its
    // tile).
    router.refresh();
    router.push(`/library/${playlist.id}`);
  }

  const sheet = open ? (
    <BottomSheet title="New playlist" busy={busy} onClose={() => setOpen(false)}>
      <PlaylistNameForm
        suggested={nextPlaylistName(names)}
        busy={busy}
        error={error}
        onSubmit={(name) => void create(name)}
        onCancel={() => setOpen(false)}
      />
    </BottomSheet>
  ) : null;

  return {
    ask: () => {
      setError(null);
      setOpen(true);
    },
    sheet,
  };
}

/**
 * Library's +, top right, where Spotify keeps its own: a full-width "New
 * playlist" bar was the biggest thing on the screen (design review, Nov
 * 2026) for something done once a month.
 */
export default function NewPlaylistButton({ names }: { names: readonly string[] }) {
  const { ask, sheet } = useNewPlaylist(names);
  return (
    <>
      <button
        type="button"
        onClick={ask}
        aria-label="New playlist"
        className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-95"
      >
        <Plus size={24} />
      </button>
      {sheet}
    </>
  );
}
