"use client";

import { usePathname, useRouter } from "next/navigation";
import { lazy, Suspense, useState } from "react";
import { ArrowDownToLine, AudioLines, BookOpen, CircleCheck, Heart, Info, ListChecks, ListEnd, ListMinus, ListPlus, MoreVertical, Pencil, Scissors, Trash2, User } from "lucide-react";
import { useCanEdit } from "@/components/role-provider";
import { useDownloadState } from "@/components/use-downloads";
import { download, removeDownload } from "@/lib/downloads";
import { emitLibraryChanged } from "@/lib/streak-event";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import type { PlayerTrack } from "@/lib/types";
import { isStreamedAudio } from "@/lib/streamed-audio";

/**
 * The four panels this menu opens, split out of the startup bundle.
 *
 * They are the heaviest client code in the app — the trim sheet alone is a
 * thousand lines around a canvas waveform renderer, and the split dialog
 * carries the same renderer again — and a plain import put all of it on the
 * critical path of a cold open. `TrackMenu` renders inside every track row and
 * inside the now-playing sheet, so a phone was downloading and evaluating the
 * whole audio editor before home could respond to a tap, to draw a ⋮ button.
 *
 * None of it can be reached in fewer than two taps (⋮, then the row), and
 * `openPanels` below spends the gap between those two taps fetching it, so in
 * practice the chunk is already there by the time a panel is asked for.
 */
const AddToPlaylistSheet = lazy(() => import("@/components/add-to-playlist-sheet"));
const TrackEditDialog = lazy(() => import("@/components/track-edit-dialog"));
const TrackTrimSheet = lazy(() => import("@/components/track-trim-sheet"));
const TrackSplitDialog = lazy(() => import("@/components/track-split-dialog"));
const ReviewSheet = lazy(() => import("@/components/review-sheet"));
const CreditsSheet = lazy(() => import("@/components/credits-sheet"));
const ClaimSheet = lazy(() => import("@/components/claim-sheet"));

/**
 * Warms all four while the menu itself is on screen. Fire-and-forget: a
 * failure here is not an error, it just means `lazy` fetches on demand the way
 * it would have anyway.
 */
function openPanels() {
  void import("@/components/add-to-playlist-sheet");
  void import("@/components/track-edit-dialog");
  void import("@/components/track-trim-sheet");
  void import("@/components/track-split-dialog");
  void import("@/components/review-sheet");
  void import("@/components/credits-sheet");
}

/** Which panel is open. Only ever one at a time. */
type Panel =
  | null
  | "menu"
  | "playlists"
  | "details"
  | "trim"
  | "split"
  | "review"
  | "credits"
  | "claim"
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
  favorite,
}: {
  track: PlayerTrack;
  playlistId?: string;
  /**
   * The heart, for a list row: it moved off the row into this menu, as
   * Spotify keeps it (the owner's pick, Nov 2026) — on the row it was a 28px
   * target beside the menu's. Left out where the heart is drawn anyway (the
   * full player).
   */
  favorite?: { on: boolean; toggle: () => void };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { removeFromQueue, addToQueue, refreshTrack } = usePlayer();
  const canEdit = useCanEdit();
  const offline = useDownloadState(track.audioUrl);
  const toast = useToast();

  const { id: trackId, title: trackTitle } = track;

  // Seeded tracks stream from mp3quran.net, so there's no file of ours to cut.
  // A zero duration means the length was never probed, and the editors need it
  // to place their handles.
  // Ours is anything not streamed from mp3quran: local files in development
  // and R2 addresses in production. Checking for "/api/files/" only (until
  // Nov 2026) hid Review, Cut by hand and Split for every recording in
  // production, all eleven of which are served straight from R2.
  const canEditAudio = !isStreamedAudio(track.audioUrl) && track.durationSeconds > 0;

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
      emitLibraryChanged();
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
      // A saved copy of a deleted recitation is space nothing can reach.
      void removeDownload(track.audioUrl).catch(() => {});
      setPanel(null);
      toast(`Deleted “${trackTitle}”`);
      // Deleting a reciter's last recitation removes the reciter too, and on
      // their own page that left a "Not found" where you had just been
      // (Nov 2026). Leave the page that's gone; anywhere else, stay.
      const { removedReciter } = (await res.json().catch(() => ({}))) as { removedReciter?: string | null };
      emitLibraryChanged();
      if (removedReciter && window.location.pathname === `/reciter/${track.reciterId}`) {
        router.replace("/library");
        return;
      }
      router.refresh();
    }
  }

  return (
    <>
      <button
        onClick={() => {
          setPanel("menu");
          openPanels();
        }}
        aria-label={`More options for ${trackTitle}`}
        // 48px, pulled right by its own padding so the dots stay where they
        // were against the row's edge. It was 36px: under the size every other
        // target here is held to, on the one control each row has.
        className="-mr-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted transition hover:text-text"
      >
        <MoreVertical size={16} />
      </button>

      {panel === "menu" && (
        <BottomSheet usage="sheet:track-menu" title={trackTitle} onClose={() => setPanel(null)}>
          {/* First, and everyone's: the queue lives on this phone and writes
              nothing to the library, so a listener can use it as well. */}
          <SheetRow
            icon={<ListEnd size={18} />}
            label="Add to queue"
            usage="menu:queue"
            onClick={() => {
              addToQueue(track);
              setPanel(null);
              toast("Added to queue");
            }}
          />
          {favorite && (
            <SheetRow
              icon={<Heart size={18} className={favorite.on ? "text-accent" : ""} fill={favorite.on ? "currentColor" : "none"} />}
              label={favorite.on ? "Remove from favorites" : "Add to favorites"}
              onClick={() => {
                favorite.toggle();
                setPanel(null);
                toast(favorite.on ? "Removed from favorites" : "Added to favorites");
              }}
            />
          )}
          {/* Everyone's, like the queue: it's this phone's storage. */}
          <SheetRow
            icon={offline.saved ? <CircleCheck size={18} /> : <ArrowDownToLine size={18} />}
            label={
              offline.progress !== null
                ? `Downloading ${Math.round(offline.progress * 100)}%`
                : offline.saved
                  ? "Remove download"
                  : "Download"
            }
            usage={offline.saved ? undefined : "menu:download"}
            hint={offline.saved ? "Saved on this phone for listening offline" : "Save on this phone to listen offline"}
            disabled={offline.progress !== null}
            onClick={() => {
              setPanel(null);
              if (offline.saved) {
                void removeDownload(track.audioUrl).then(() => toast("Download removed"));
                return;
              }
              toast("Downloading…");
              download(track.audioUrl, track)
                .then(() => toast(`Downloaded “${trackTitle}”`))
                .catch((err: Error) => toast(err.message));
            }}
          />
          {/* Nowhere you already are: on the reciter's own page this row
              went to the page it was opened on (Dec 14 2026), and the same
              for the surah's below. */}
          {pathname !== `/reciter/${track.reciterId}` && (
            <SheetRow
              icon={<User size={18} />}
              label="Go to reciter"
              usage="menu:reciter"
              onClick={() => {
                setPanel(null);
                router.push(`/reciter/${track.reciterId}#track-${track.id}`);
              }}
            />
          )}
          {/* Every reciter's recording of this surah (app/(app)/surah). */}
          {track.surahNumber && pathname !== `/surah/${track.surahNumber}` && (
            <SheetRow
              icon={<BookOpen size={18} />}
              label="Go to surah"
              onClick={() => {
                setPanel(null);
                router.push(`/surah/${track.surahNumber}`);
              }}
            />
          )}

          {/* Everyone's: who recited it and where it was first posted
              (components/credits-sheet.tsx, the owner's pick Dec 10 2026). */}
          <SheetRow icon={<Info size={18} />} label="Credits" onClick={() => setPanel("credits")} />

          {/* No Share row. It sat here greyed out, "Coming soon", from Nov
              2026 at the owner's word (a link only plays for someone with a
              Layl invite); on Dec 14 2026 they had it taken out as a row
              that does nothing. It comes back when a link can be opened. */}

          {/* Playlists are each account's own, so these are everyone's. */}
          <div className="my-1 h-px bg-border/60" />
          <SheetRow
            icon={<ListPlus size={18} />}
            label="Add to playlist"
            usage="menu:playlist"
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

          {canEdit && (
          <>
          <SheetRow
            icon={<Pencil size={18} />}
            label="Edit details"
            hint="Title, reciter, surah and ayah range"
            onClick={() => setPanel("details")}
          />

          {canEditAudio && (
            <>
              {/* First of the audio rows: what it was heard as, what's in it,
                  and what's cut, each piece playable. Trim is still here for
                  anything the review can't express. */}
              <SheetRow
                icon={<ListChecks size={18} />}
                label="Review & cut"
                hint="Check what it heard, cut what isn't the surah"
                onClick={() => setPanel("review")}
              />
              <SheetRow
                icon={<AudioLines size={18} />}
                label="Cut by hand"
                hint="Set where it starts and ends on the waveform"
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
          </>
          )}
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

      {/*
        One boundary around all four, with nothing for a fallback. A panel is
        opened from the menu sheet that is still on screen behind it, and
        `openPanels` started the fetch a tap ago — so the gap this covers is
        usually no frames at all, and a spinner flashed into it would be the
        only thing anyone noticed.
      */}
      <Suspense fallback={null}>
        {panel === "playlists" && (
          <AddToPlaylistSheet trackIds={[trackId]} onClose={() => setPanel(null)} />
        )}


        {panel === "details" && (
          <TrackEditDialog
            track={track}
            onClose={(saved) => {
              setPanel(null);
              if (saved) {
                // The mini player and lock screen show the new title too.
                refreshTrack(trackId);
                router.refresh();
                emitLibraryChanged();
              }
            }}
          />
        )}

        {panel === "trim" && (
          <TrackTrimSheet
            track={track}
            onClose={(changed) => {
              setPanel(null);
              if (changed) {
                // A new render: refresh the queue's copy rather than removing
                // it, which threw a playing recitation out of the player.
                refreshTrack(trackId, track.audioUrl);
                toast("Trim applied");
                router.refresh();
                emitLibraryChanged();
              }
            }}
          />
        )}

        {panel === "review" && (
          <ReviewSheet
            track={track}
            onCutByHand={() => setPanel("trim")}
            onFixLabel={() => setPanel("details")}
            onClose={(changed) => {
              setPanel(null);
              if (changed) {
                // Same as a trim: refresh the queue's copy.
                refreshTrack(trackId, track.audioUrl);
                toast("Saved");
                router.refresh();
                emitLibraryChanged();
              }
            }}
          />
        )}

        {panel === "credits" && (
          <CreditsSheet track={track} onClose={() => setPanel(null)} onClaim={() => setPanel("claim")} />
        )}

        {panel === "claim" && <ClaimSheet track={track} onClose={() => setPanel(null)} />}

        {panel === "split" && (
          <TrackSplitDialog
            track={track}
            onClose={(split) => {
              setPanel(null);
              if (split) {
                // The original row is gone, so the queue is holding a dead URL.
                removeFromQueue(trackId);
                void removeDownload(track.audioUrl).catch(() => {});
                toast("Split into separate tracks");
                router.refresh();
                emitLibraryChanged();
              }
            }}
          />
        )}
      </Suspense>
    </>
  );
}
