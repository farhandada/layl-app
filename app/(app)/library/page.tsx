import PrefetchLink from "@/components/prefetch-link";
import { getRole } from "@/lib/session-role";
import { AlertCircle, Heart, ListMusic } from "lucide-react";
import TrackList from "@/components/track-list";
import NewPlaylistForm from "@/components/new-playlist-form";
import SignOutButton from "@/components/sign-out-button";
import {
  getFavorites,
  getPlaylists,
  getTracksNeedingReview,
} from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Library · Layl" };

export default async function LibraryPage() {
  const canEdit = (await getRole()) === "admin";
  const [favorites, playlists, untagged] = await Promise.all([
    getFavorites(),
    getPlaylists(),
    getTracksNeedingReview(),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <h1 className="mb-8 text-2xl font-semibold tracking-tight">Library</h1>

      {/* Drafts are unconfirmed guesses — exactly what a listener must not
          be shown as the library. */}
      {canEdit && untagged.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
            <AlertCircle size={18} className="text-amber-400" />
            Waiting for you
          </h2>
          {/* Built as one string so JSX line-trimming can't eat the spaces. */}
          <p className="mb-3 text-xs text-muted">
            {untagged.length === 1
              ? "1 recitation is waiting on you."
              : `${untagged.length} recitations are waiting on you.`}{" "}
            Anything imported from the queue is held here until you confirm it —
            it stays out of the library, search and your reciters&rsquo; pages
            until then, because the surah below is only a guess and has been
            wrong before. Open{" "}
            <span className="text-text">⋮ → Edit details</span>, correct
            whatever&rsquo;s off, and save to publish it.
          </p>
          <TrackList tracks={untagged} showReciter />
        </section>
      )}

      {/*
        Favorites sits in the same list as the playlists, pinned above them,
        rather than dumping its own tracks inline over the top of the page.
        Hearting something builds a collection you open, the way Liked Songs
        does — and inline it meant scrolling past every favorite to reach a
        playlist, which got worse with every heart.
      */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ListMusic size={18} className="text-muted" />
            Collections
          </h2>
        </div>

        {canEdit && <NewPlaylistForm />}

        <ul className="mt-4 divide-y divide-border/60">
          <li>
            <PrefetchLink
              href="/library/favorites"
              className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-accent to-accent-soft text-black">
                <Heart size={18} fill="currentColor" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">Favorites</p>
                <p className="text-xs text-muted">
                  {favorites.length}{" "}
                  {favorites.length === 1 ? "recitation" : "recitations"}
                </p>
              </div>
            </PrefetchLink>
          </li>

          {playlists.map((playlist) => (
            <li key={playlist.id}>
              <PrefetchLink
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
              </PrefetchLink>
            </li>
          ))}
        </ul>
      </section>

      {/* The phone's only way out. The sidebar's Sign out is desktop-only,
          so on a phone there was none at all — a tester couldn't leave and
          nobody could switch roles. md:hidden because the sidebar has it. */}
      <div className="mt-12 border-t border-border/60 pt-4 md:hidden">
        <SignOutButton className="min-h-12 w-full rounded-lg px-2 text-left text-sm text-muted transition hover:text-text disabled:opacity-50" />
      </div>
    </div>
  );
}
