"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, ListMusic, Loader2, Plus } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";

type PlaylistOption = { id: string; name: string; trackCount: number };

/**
 * Picks a playlist to add recitations to.
 *
 * Takes an array of track ids rather than one, so a future multi-select can
 * open the same sheet without this needing to change. Adding one track is just
 * the one-element case.
 */
export default function AddToPlaylistSheet({
  trackIds,
  onClose,
}: {
  trackIds: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [playlists, setPlaylists] = useState<PlaylistOption[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/playlists")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setPlaylists(d.playlists ?? []);
      })
      .catch(() => {
        if (!cancelled) setPlaylists([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const count = trackIds.length;
  const noun = count === 1 ? "recitation" : `${count} recitations`;

  async function addTo(playlist: PlaylistOption) {
    if (busyId) return;
    setBusyId(playlist.id);
    setError(null);

    // Sequential rather than parallel: position is assigned per insert, so
    // firing these at once would race for the same slot.
    for (const trackId of trackIds) {
      const res = await fetch(`/api/playlists/${playlist.id}/tracks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId }),
      }).catch(() => null);

      if (!res?.ok) {
        setBusyId(null);
        setError(`Couldn't add to ${playlist.name}.`);
        return;
      }
    }

    setBusyId(null);
    toast(`Added to ${playlist.name}`);
    onClose();
    router.refresh();
  }

  /** Creates a playlist with a generated name and drops the tracks straight in. */
  async function createAndAdd() {
    if (busyId) return;
    setBusyId("new");
    setError(null);

    const res = await fetch("/api/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);

    if (!res?.ok) {
      setBusyId(null);
      setError("Couldn't create a playlist.");
      return;
    }

    const { playlist } = await res.json();
    await addTo({ id: playlist.id, name: playlist.name, trackCount: 0 });
  }

  return (
    <BottomSheet title={`Add ${noun} to…`} onClose={onClose}>
      <SheetRow
        icon={<Plus size={18} />}
        label="New playlist"
        hint="Creates one and adds it straight away"
        disabled={busyId !== null}
        trailing={
          busyId === "new" ? <Loader2 size={15} className="animate-spin" /> : null
        }
        onClick={createAndAdd}
      />

      <div className="my-1 h-px bg-border/60" />

      {playlists === null && (
        <p className="flex items-center gap-2 px-5 py-3 text-sm text-muted">
          <Loader2 size={14} className="animate-spin" />
          Loading…
        </p>
      )}

      {playlists?.length === 0 && (
        <p className="px-5 py-3 text-sm text-muted">
          No playlists yet — make one above.
        </p>
      )}

      {playlists?.map((playlist) => (
        <SheetRow
          key={playlist.id}
          icon={<ListMusic size={18} />}
          label={playlist.name}
          hint={`${playlist.trackCount} ${playlist.trackCount === 1 ? "recitation" : "recitations"}`}
          disabled={busyId !== null}
          trailing={
            busyId === playlist.id ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Check size={16} className="opacity-0" />
            )
          }
          onClick={() => addTo(playlist)}
        />
      ))}

      {error && (
        <p role="status" className="px-5 py-3 text-sm text-red-400">
          {error}
        </p>
      )}
    </BottomSheet>
  );
}
