import { getRole } from "@/lib/session-role";
import { AlertCircle } from "lucide-react";
import TrackList from "@/components/track-list";
import NewPlaylistButton from "@/components/new-playlist-form";
import AccountAvatar from "@/components/account-avatar";
import LibraryList from "@/components/library-list";
import { getFavorites, getLibraryItems, getTracksNeedingReview } from "@/lib/queries";
import { currentAccount } from "@/lib/account";
import { myContributions } from "@/lib/link-requests";

export const dynamic = "force-dynamic";
export const metadata = { title: "Library · Layl" };

export default async function LibraryPage() {
  const canEdit = (await getRole()) === "admin";
  const { accountId } = await currentAccount();
  const [favorites, items, untagged, contributed] = await Promise.all([
    getFavorites(),
    // Each account's own: a tester's playlists and follows are theirs.
    getLibraryItems(),
    // Drafts are the owner's to confirm; a tester never sees them.
    canEdit ? getTracksNeedingReview() : [],
    // What a tester sent from Add that is now in; the owner sends nothing.
    canEdit ? [] : myContributions(accountId),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10">
      <div className="mb-5 flex items-center gap-3">
        <AccountAvatar />
        <h1 className="flex-1 text-2xl font-semibold tracking-tight">Library</h1>
        {/* Everyone's own: a tester's playlists and hearts are theirs. */}
        <NewPlaylistButton names={items.filter((i) => i.kind === "playlist").map((i) => i.name)} />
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

      <LibraryList items={items} favorites={favorites} contributions={contributed.length} />
    </div>
  );
}
