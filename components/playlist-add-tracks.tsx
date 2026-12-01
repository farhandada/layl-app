"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Loader2, Plus, Search, X } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/** Long enough that typing doesn't fire a request per keystroke. */
const DEBOUNCE_MS = 250;

/**
 * Finds recitations and drops them into this playlist without leaving the page.
 *
 * An empty playlist used to say "add tracks from any list" and give no way to do
 * it, which meant going somewhere else, finding a track, and adding it from
 * there — for every track.
 */
export default function PlaylistAddTracks({
  playlistId,
  playlistName,
  /** Already in the playlist, so they can be marked rather than added twice. */
  existingTrackIds,
}: {
  playlistId: string;
  playlistName: string;
  existingTrackIds: string[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [open, setOpen] = useState(existingTrackIds.length === 0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlayerTrack[]>([]);
  const [searching, setSearching] = useState(false);
  // Added since the page last told us what's in the playlist. Kept against
  // that list rather than forever: a recitation added here and then removed
  // with ⋮ stayed ticked and disabled until the page was left.
  const base = existingTrackIds.join(",");
  const [addedSince, setAddedSince] = useState<{ base: string; ids: string[] }>({ base, ids: [] });
  const added = addedSince.base === base ? addedSince.ids : [];
  const [busyId, setBusyId] = useState<string | null>(null);

  const inPlaylist = new Set([...existingTrackIds, ...added]);

  // Results belong to the current query, so an emptied box shows nothing
  // without having to reset anything.
  const visible = query.trim() ? results : [];

  useEffect(() => {
    const q = query.trim();
    if (!q) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((d) => {
          if (cancelled) return;
          setResults(d.tracks ?? []);
          setSearching(false);
        })
        .catch(() => {
          if (!cancelled) setSearching(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function add(track: PlayerTrack) {
    if (busyId) return;
    setBusyId(track.id);

    const res = await fetch(`/api/playlists/${playlistId}/tracks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackId: track.id }),
    }).catch(() => null);

    setBusyId(null);
    if (!res?.ok) {
      toast("Couldn't add it. Check your connection and try again.", { failed: true });
      return;
    }

    // Marked locally so the row updates immediately; the refresh brings the
    // real list along behind it.
    setAddedSince((a) => ({ base, ids: [...(a.base === base ? a.ids : []), track.id] }));
    toast(`Added to ${playlistName}`);
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-2 px-4 text-sm font-medium transition hover:bg-surface-2/70"
      >
        <Plus size={16} />
        Add recitations
      </button>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-surface-2/40 p-3">
      <div className="flex items-center gap-2">
        {/* A label, so a tap anywhere in the box lands in the field: the
            input itself is one line of text, 24px tall. */}
        {/* min-w-0, or the box can't shrink to make room: once the playlist
            held anything, "Done" appeared beside it and was pushed 21px off
            the right edge, and the whole page scrolled sideways. */}
        <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface px-3">
          <Search size={16} className="shrink-0 text-muted" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              // Flagged here rather than in the effect: an event handler is
              // where React expects a state change like this to originate.
              setSearching(e.target.value.trim().length > 0);
            }}
            placeholder="Search your library"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Search for recitations to add"
            autoFocus={existingTrackIds.length === 0}
            className="min-w-0 flex-1 bg-transparent text-base placeholder:text-muted focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="-mr-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted transition hover:text-text"
            >
              <X size={15} />
            </button>
          )}
        </label>
        {existingTrackIds.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-12 shrink-0 rounded-xl px-3 text-sm text-muted transition hover:text-text"
          >
            Done
          </button>
        )}
      </div>

      {searching && (
        <p className="flex items-center gap-2 px-2 py-3 text-sm text-muted">
          <Loader2 size={14} className="animate-spin" />
          Searching…
        </p>
      )}

      {!searching && query.trim() && visible.length === 0 && (
        <p className="px-2 py-3 text-sm text-muted">
          Nothing matched “{query.trim()}”.
        </p>
      )}

      {!searching && !query.trim() && (
        <p className="px-2 py-3 text-sm text-muted">
          Search by surah, reciter or number.
        </p>
      )}

      <ul className="mt-1">
        {visible.map((track) => {
          const already = inPlaylist.has(track.id);
          return (
            <li key={track.id}>
              <button
                type="button"
                onClick={() => add(track)}
                disabled={already || busyId !== null}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-surface disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {trackDisplayTitle(track)}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {track.reciterName}
                    {track.durationSeconds > 0 && ` · ${formatTime(track.durationSeconds)}`}
                  </span>
                </span>
                <span className="shrink-0 text-muted">
                  {busyId === track.id ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : already ? (
                    <Check size={16} className="text-accent" />
                  ) : (
                    <Plus size={16} />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
