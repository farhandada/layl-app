import BackButton from "@/components/back-button";
import { getRole } from "@/lib/session-role";
import { notFound } from "next/navigation";
import { ListMusic } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import DownloadAllButton from "@/components/download-all-button";
import DeletePlaylistButton from "@/components/delete-playlist-button";
import PlaylistAddTracks from "@/components/playlist-add-tracks";
import PlaylistReorder from "@/components/playlist-reorder";
import PlaylistTitle from "@/components/playlist-title";
import { getPlaylist } from "@/lib/queries";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const playlist = await getPlaylist(id);
  return { title: playlist ? `${playlist.name} · Layl` : "Layl" };
}

export default async function PlaylistPage({ params }: Props) {
  const { id } = await params;
  const [playlist, role] = await Promise.all([getPlaylist(id), getRole()]);
  const canEdit = role === "admin";
  if (!playlist) notFound();

  // Borrowed from the first track's picture, so a filled playlist stops
  // looking like an empty one — the track's own cover, else its reciter's
  // photo, the same fallback the player draws. Cover-only left every playlist
  // of library recitations blank: the mp3quran tracks, most of the library,
  // have no cover of their own. Falls back to the placeholder tile.
  const first = playlist.tracks.find((t) => t.coverUrl || t.reciterPhotoUrl);
  const cover = first ? (first.coverUrl ?? first.reciterPhotoUrl) : null;

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <div className="h-36 w-36 shrink-0 overflow-hidden rounded-xl bg-surface-2 shadow-2xl sm:h-44 sm:w-44">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-accent">
              <ListMusic size={48} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-muted uppercase">
            Playlist
          </p>
          {canEdit ? (
            <PlaylistTitle playlistId={playlist.id} name={playlist.name} />
          ) : (
            <h1 className="truncate text-3xl font-bold tracking-tight sm:text-4xl">
              {playlist.name}
            </h1>
          )}
          <p className="mt-2 text-sm text-muted">
            {playlist.tracks.length}{" "}
            {playlist.tracks.length === 1 ? "track" : "tracks"}
          </p>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <PlayAllButton tracks={playlist.tracks} />
        <ShuffleButton tracks={playlist.tracks} />
        <DownloadAllButton tracks={playlist.tracks} />
        {canEdit && <PlaylistReorder playlistId={playlist.id} tracks={playlist.tracks} />}
        {canEdit && <DeletePlaylistButton playlistId={playlist.id} name={playlist.name} />}
      </div>

      {/* Opens itself when the playlist is empty, since there's nothing else to
          do on the page at that point. */}
      {canEdit && (
      <div className="mb-5">
        <PlaylistAddTracks
          playlistId={playlist.id}
          playlistName={playlist.name}
          existingTrackIds={playlist.tracks.map((t) => t.id)}
        />
      </div>
      )}

      <TrackList
        tracks={playlist.tracks}
        showReciter
        playlistId={playlist.id}
        emptyMessage="Nothing here yet — search above to add your first recitation."
      />
    </div>
  );
}
