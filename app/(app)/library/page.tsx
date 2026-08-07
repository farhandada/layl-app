import Link from "next/link";
import { AlertCircle, Heart, ListMusic } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import NewPlaylistForm from "@/components/new-playlist-form";
import {
  getFavorites,
  getPlaylists,
  getTracksNeedingReview,
} from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Library · Recitations" };

export default async function LibraryPage() {
  const [favorites, playlists, untagged] = await Promise.all([
    getFavorites(),
    getPlaylists(),
    getTracksNeedingReview(),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 md:px-8 md:pt-10">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">Library</h1>

      {untagged.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
            <AlertCircle size={18} className="text-amber-400" />
            Needs tagging
          </h2>
          {/* Built as one string so JSX line-trimming can't eat the spaces. */}
          <p className="mb-3 text-xs text-muted">
            {untagged.length === 1
              ? "1 recitation is waiting on you: either no surah was identified, or detection wasn't confident enough to apply its guess."
              : `${untagged.length} recitations are waiting on you: either no surah was identified, or detection wasn't confident enough to apply its guess.`}{" "}
            Open <span className="text-text">⋮ → Edit details</span> and save to
            confirm or correct.
          </p>
          <TrackList tracks={untagged} showReciter />
        </section>
      )}

      <section className="mb-10">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Heart size={18} className="text-accent" fill="currentColor" />
            Favorites
          </h2>
          <PlayAllButton tracks={favorites} />
        </div>
        <TrackList
          tracks={favorites}
          showReciter
          emptyMessage="Tap the heart on any recitation to save it here."
        />
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ListMusic size={18} className="text-muted" />
            Playlists
          </h2>
        </div>

        <NewPlaylistForm />

        {playlists.length === 0 ? (
          <p className="px-1 py-4 text-sm text-muted">No playlists yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border/60">
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <Link
                  href={`/library/${playlist.id}`}
                  className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">
                    <ListMusic size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{playlist.name}</p>
                    <p className="text-xs text-muted">
                      {playlist._count.tracks}{" "}
                      {playlist._count.tracks === 1 ? "track" : "tracks"}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
