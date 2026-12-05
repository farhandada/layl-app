"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowUpDown, GripVertical } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import { pictureSrc } from "@/lib/picture-src";
import { useDragReorder } from "@/components/use-drag-reorder";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * Puts a playlist in a different order: a sheet of its recitations, each
 * moved by its handle, the same drag the queue uses.
 *
 * A sheet rather than handles on the page's own list, which already spends a
 * row's width on play, the heart and ⋮, and scrolls under the thumb — the one
 * gesture a drag has to win against.
 *
 * Each move is saved as it is made, so closing the sheet has nothing left to
 * lose. The saves go one after another, each carrying the whole order, so the
 * last to land is always the order on screen.
 */
export default function PlaylistReorder({
  playlistId,
  tracks,
}: {
  playlistId: string;
  tracks: PlayerTrack[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Only exists while the sheet is open, so there's no copy of the page's
  // order to keep in step: opening again starts from the prop.
  const [order, setOrder] = useState<PlayerTrack[]>([]);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const changed = useRef(false);

  function move(from: number, to: number) {
    if (from === to) return;
    const before = order;
    const next = [...order];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setOrder(next);
    setError(null);
    changed.current = true;

    const ids = next.map((t) => t.id);
    saving.current = saving.current.then(() =>
      fetch(`/api/playlists/${playlistId}/tracks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackIds: ids }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(String(res.status));
        })
        .catch(() => {
          // Put back the order before this move only if nothing has moved
          // since; a later move's save carries its own whole order anyway.
          setOrder((current) => (current === next ? before : current));
          setError("Couldn't save that move. Check your connection and try again.");
        }),
    );
  }

  const { dragging, rowStyle, handleProps } = useDragReorder(order.length, move);

  function close() {
    setOpen(false);
    if (changed.current) {
      changed.current = false;
      // After the last save has landed, or the page would redraw the old order.
      void saving.current.then(() => router.refresh());
    }
  }

  if (tracks.length < 2) return null;

  return (
    <>
      <button
        onClick={() => {
          setOrder(tracks);
          setError(null);
          setOpen(true);
        }}
        aria-label="Reorder playlist"
        className="flex h-12 w-12 items-center justify-center rounded-full border border-border text-text transition hover:border-accent hover:text-accent"
      >
        <ArrowUpDown size={18} />
      </button>

      {open && (
        <BottomSheet title="Hold a handle and drag to reorder" onClose={close}>
          {error && (
            <p role="status" className="px-5 pb-2 text-xs text-red-400">
              {error}
            </p>
          )}
          <ul className="px-3">
            {order.map((track, i) => (
              <li
                key={track.id}
                className={`relative ${dragging === i ? "z-10" : ""}`}
                style={rowStyle(i)}
              >
                <div
                  className={`flex min-h-16 items-center gap-3 rounded-lg pl-2 ${
                    dragging === i ? "bg-surface-2 shadow-2xl" : "bg-surface"
                  }`}
                >
                  {track.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={pictureSrc(track.coverUrl)} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
                  ) : (
                    <ReciterAvatar
                      name={track.reciterName}
                      src={track.reciterPhotoUrl}
                      className="h-11 w-11 shrink-0 rounded-md"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px]">{trackDisplayTitle(track)}</span>
                    <span className="block truncate text-[13px] text-muted">{track.reciterName}</span>
                  </span>

                  {/* VoiceOver can't drag a handle, so the same move is two
                      buttons it can reach. Hidden on screen. */}
                  <span className="sr-only">
                    {i > 0 && (
                      <button type="button" onClick={() => move(i, i - 1)}>
                        Move {trackDisplayTitle(track)} up
                      </button>
                    )}
                    {i < order.length - 1 && (
                      <button type="button" onClick={() => move(i, i + 1)}>
                        Move {trackDisplayTitle(track)} down
                      </button>
                    )}
                  </span>
                  <span
                    aria-hidden
                    // No scrolling from the handle: it is the one place a
                    // vertical drag means "move this".
                    className="flex h-12 w-12 shrink-0 cursor-grab touch-none items-center justify-center text-muted"
                    {...handleProps(i)}
                  >
                    <GripVertical size={18} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </BottomSheet>
      )}
    </>
  );
}
