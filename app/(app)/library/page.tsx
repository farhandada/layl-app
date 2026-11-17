import PrefetchLink from "@/components/prefetch-link";
import { getRole } from "@/lib/session-role";
import { AlertCircle, Heart, History, ListMusic, Users } from "lucide-react";
import ReciterCircles from "@/components/reciter-circles";
import TrackList from "@/components/track-list";
import { TesterRecentlyPlayed } from "@/components/tester-history";
import NewPlaylistForm from "@/components/new-playlist-form";
import AccountAvatar from "@/components/account-avatar";
import {
  getFavorites,
  getPlaylists,
  getRecentlyPlayedTracks,
  getReciters,
  getTracksNeedingReview,
} from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Library · Layl" };

export default async function LibraryPage() {
  const canEdit = (await getRole()) === "admin";
  const [favorites, playlists, untagged, reciters, recent] = await Promise.all([
    getFavorites(),
    getPlaylists(),
    getTracksNeedingReview(),
    getReciters({ withRecitations: true }),
    // The owner's "last played"; a tester's own is on their phone.
    canEdit ? getRecentlyPlayedTracks(5) : [],
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <div className="mb-8 flex items-center gap-3">
        <AccountAvatar />
        <h1 className="text-2xl font-semibold tracking-tight">Library</h1>
      </div>

      {/* Drafts are unconfirmed guesses — exactly what a listener must not
          be shown as the library. */}
      {canEdit && untagged.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
            <AlertCircle size={18} className="text-amber-400" />
            Waiting for you
          </h2>
          {/* Short now that the edit sheet itself says it's a draft and
              offers "Save and publish"; this was a paragraph of instructions
              standing in for a button that didn't say what it did. */}
          <p className="mb-3 text-xs text-muted">
            {untagged.length === 1 ? "Not in the library yet" : `${untagged.length} not in the library yet`}
            {" — the surah is a guess. Tap ⋮ → Edit details to check and publish."}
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
          {/* A listener can't heart anything, so an empty Favorites is a
              dead end for them: shown only when it has something to play. */}
          {(canEdit || favorites.length > 0) && (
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
          )}

          {playlists.map((playlist) => (
            <li key={playlist.id}>
              <PrefetchLink
                href={`/library/${playlist.id}`}
                className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-muted">
                  {playlist.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={playlist.coverUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ListMusic size={18} />
                  )}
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

        {/* A listener with nothing to open saw this section's heading over
            nothing at all, which reads as a screen that failed to load.
            Seen in the Simulator signed in as a tester, Nov 2026. */}
        {!canEdit && favorites.length === 0 && playlists.length === 0 && (
          <p className="px-2 py-6 text-sm text-muted">
            Nothing saved here yet. Favorites and playlists will show up here once
            they&apos;re made.
          </p>
        )}
      </section>

      {/* Until Nov 2026 Library was a playlist button and Favorites, which
          on a phone is a mostly empty screen behind a tab. These are what a
          library is for after that: the people in it, and where you were. */}
      {reciters.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Users size={18} className="text-muted" />
              Reciters
            </h2>
            <PrefetchLink
              href="/reciters"
              className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
            >
              See all →
            </PrefetchLink>
          </div>
          <ReciterCircles
            reciters={reciters.map((r) => ({
              id: r.id,
              name: r.name,
              photoUrl: r.photoUrl,
              caption: `${r.trackCount} ${r.trackCount === 1 ? "recitation" : "recitations"}`,
            }))}
          />
        </section>
      )}

      {!canEdit && <TesterRecentlyPlayed />}
      {recent.length > 0 && (
        <section className="mt-10 mb-6">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
            <History size={18} className="text-muted" />
            Recently played
          </h2>
          <TrackList tracks={recent} showReciter showNumber={false} />
        </section>
      )}
    </div>
  );
}
