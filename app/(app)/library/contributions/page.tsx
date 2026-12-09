import BackButton from "@/components/back-button";
import { AudioLines } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { currentAccount } from "@/lib/account";
import { myContributions } from "@/lib/link-requests";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your contributions · Layl" };

/**
 * What this person sent from Add that the owner has added (Dec 9 2026, the
 * owner's ask: "a your contributions section in library"). Laid out like
 * Favorites. The Add tab keeps only what is still waiting or was not added,
 * so each list has one home; the "it's in" notification opens here.
 */
export default async function ContributionsPage() {
  const { accountId } = await currentAccount();
  const tracks = await myContributions(accountId);

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(180deg,#0c1e33_0%,#0a1524_100%)] text-accent shadow-2xl sm:h-44 sm:w-44">
          <AudioLines size={48} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Your contributions</h1>
          <p className="mt-2 text-sm text-muted">
            {tracks.length} {tracks.length === 1 ? "recitation" : "recitations"}
          </p>
        </div>
      </header>
      {tracks.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <PlayAllButton tracks={tracks} />
          <ShuffleButton tracks={tracks} />
        </div>
      )}
      <TrackList tracks={tracks} showReciter emptyMessage="Nothing added yet" />
    </div>
  );
}
