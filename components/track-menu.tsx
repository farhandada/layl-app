"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AudioLines,
  ListMinus,
  ListPlus,
  MoreVertical,
  Pencil,
  Scissors,
  Trash2,
} from "lucide-react";
import AddToPlaylistSheet from "@/components/add-to-playlist-sheet";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import TrackTrimSheet from "@/components/track-trim-sheet";
import TrackEditDialog from "@/components/track-edit-dialog";
import TrackSplitDialog from "@/components/track-split-dialog";
import type { PlayerTrack } from "@/lib/types";

/** Which panel is open. Only ever one at a time. */
type Panel =
  | null
  | "menu"
  | "playlists"
  | "details"
  | "trim"
  | "split"
  | "confirmDelete";

/**
 * The per-track ⋮ menu.
 *
 * A bottom sheet rather than a dropdown: this app is used on a phone, and a
 * menu anchored to a row lands wherever the row happens to be — usually out of
 * thumb reach and squeezed into a couple of hundred pixels. Every action here
 * is a full-width 48px row instead.
 */
export default function TrackMenu({
  track,
  /** Set when rendered inside a playlist, enabling "remove from this playlist". */
  playlistId,
}: {
  track: PlayerTrack;
  playlistId?: string;
}) {
  const router = useRouter();
  const { removeFromQueue } = usePlayer();
  const toast = useToast();

  const { id: trackId, title: trackTitle } = track;

  // Seeded tracks stream from mp3quran.net, so there's no file of ours to cut.
  // A zero duration means the length was never probed, and the editors need it
  // to place their handles.
  const canEditAudio =
    track.audioUrl.startsWith("/api/files/") && track.durationSeconds > 0;

  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);

  async function removeFromPlaylist() {
    if (!playlistId || busy) return;

    setBusy(true);
    const res = await fetch(
      `/api/playlists/${playlistId}/tracks?trackId=${encodeURIComponent(trackId)}`,
      { method: "DELETE" },
    ).catch(() => null);
    setBusy(false);

    if (res?.ok) {
      setPanel(null);
      toast("Removed from playlist");
      router.refresh();
    }
  }

  async function deleteTrack() {
    if (busy) return;

    setBusy(true);
    const res = await fetch(`/api/tracks/${trackId}`, { method: "DELETE" }).catch(
      () => null,
    );
    setBusy(false);

    if (res?.ok) {
      // Drop it from the queue too, so the player can't try to play a dead URL.
      removeFromQueue(trackId);
      setPanel(null);
      toast(`Deleted “${trackTitle}”`);
      router.refresh();
    }
  }

  return (
    <>
      <button
        onClick={() => setPanel("menu")}
        aria-label={`More options for ${trackTitle}`}
        className="-mr-1.5 shrink-0 rounded-full p-2.5 text-muted transition hover:text-text"
      >
        <MoreVertical size={16} />
      </button>

      {panel === "menu" && (
        <BottomSheet title={trackTitle} onClose={() => setPanel(null)}>
          <SheetRow
            icon={<ListPlus size={18} />}
            label="Add to playlist"
            onClick={() => setPanel("playlists")}
          />

          {playlistId && (
            <SheetRow
              icon={<ListMinus size={18} />}
              label="Remove from this playlist"
              disabled={busy}
              onClick={removeFromPlaylist}
            />
          )}

          <SheetRow
            icon={<Pencil size={18} />}
            label="Edit details"
            hint="Title, reciter, surah and ayah range"
            onClick={() => setPanel("details")}
          />

          {canEditAudio && (
            <>
              <SheetRow
                icon={<AudioLines size={18} />}
                label="Trim"
                hint="Set where it starts and ends"
                onClick={() => setPanel("trim")}
              />
              <SheetRow
                icon={<Scissors size={18} />}
                label="Split into separate tracks"
                hint="For a recording covering more than one surah"
                onClick={() => setPanel("split")}
              />
            </>
          )}

          <div className="my-1 h-px bg-border/60" />

          <SheetRow
            icon={<Trash2 size={18} />}
            label="Delete from library"
            danger
            onClick={() => setPanel("confirmDelete")}
          />
        </BottomSheet>
      )}

      {panel === "confirmDelete" && (
        <BottomSheet title={`Delete “${trackTitle}”?`} onClose={() => setPanel(null)}>
          <p className="px-5 pb-3 text-sm text-muted">
            This also removes the stored audio file. It can&apos;t be undone.
          </p>
          <div className="flex gap-2 px-5 pb-2">
            <button
              onClick={deleteTrack}
              disabled={busy}
              className="min-h-12 flex-1 rounded-xl bg-red-500/15 px-4 text-sm font-semibold text-red-400 transition hover:bg-red-500/25 disabled:opacity-50"
            >
              {busy ? "Deleting…" : "Delete"}
            </button>
            <button
              onClick={() => setPanel("menu")}
              className="min-h-12 rounded-xl px-4 text-sm text-muted transition hover:text-text"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}

      {panel === "playlists" && (
        <AddToPlaylistSheet trackIds={[trackId]} onClose={() => setPanel(null)} />
      )}

      {panel === "details" && (
        <TrackEditDialog
          track={track}
          onClose={(saved) => {
            setPanel(null);
            if (saved) router.refresh();
          }}
        />
      )}

      {panel === "trim" && (
        <TrackTrimSheet
          track={track}
          onClose={(changed) => {
            setPanel(null);
            if (changed) {
              // The rendered file is a new URL and the duration moved, so a
              // queued copy of this track is stale.
              removeFromQueue(trackId);
              toast("Trim applied");
              router.refresh();
            }
          }}
        />
      )}

      {panel === "split" && (
        <TrackSplitDialog
          track={track}
          onClose={(split) => {
            setPanel(null);
            if (split) {
              // The original row is gone, so the queue is holding a dead URL.
              removeFromQueue(trackId);
              toast("Split into separate tracks");
              router.refresh();
            }
          }}
        />
      )}
    </>
  );
}
