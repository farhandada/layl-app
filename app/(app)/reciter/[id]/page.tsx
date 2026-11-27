import BackButton from "@/components/back-button";
import { listenTime } from "@/lib/listen-time";
import { getRole } from "@/lib/session-role";
import ScrollToHash from "@/components/scroll-to-hash";
import ReciterAvatar from "@/components/reciter-avatar";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Headphones, Plus } from "lucide-react";
import ReciterCoverageSection from "@/components/reciter-coverage";
import ReciterHonorific from "@/components/reciter-honorific";
import ReciterMenu from "@/components/reciter-menu";
import ReciterPhotoUpload from "@/components/reciter-photo-upload";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { addressOf } from "@/lib/honorifics";
import {
  getReciter,
  getReciterCoverage,
  getReciterDeleteCount,
  getReciterMinutesThisMonth,
  getPopularReciterTracks,
  getReciterTracks,
  isFollowing,
} from "@/lib/queries";
import FollowButton from "@/components/follow-button";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const reciter = await getReciter(id);
  return {
    title: reciter
      ? `${addressOf(reciter.name, reciter.honorific)} · Layl`
      : "Layl",
  };
}

export default async function ReciterPage({ params }: Props) {
  const { id } = await params;
  const canEdit = (await getRole()) === "admin";

  const [reciter, tracks, coverage, minutesThisMonth, deleteCount, following, popular] = await Promise.all([
    getReciter(id),
    getReciterTracks(id),
    getReciterCoverage(id),
    getReciterMinutesThisMonth(id),
    // Only the owner has the menu that needs it.
    canEdit ? getReciterDeleteCount(id) : null,
    isFollowing(id),
    getPopularReciterTracks(id),
  ]);

  if (!reciter) notFound();

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/reciters" />
      <header className="mb-8 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        {/* A listener sees the same header with nothing to tap: the photo,
            the title and the ⋮ menu all write (proxy.ts refuses them). */}
        {canEdit ? (
          <ReciterPhotoUpload
            reciterId={reciter.id}
            name={reciter.name}
            photoUrl={reciter.photoUrl}
          />
        ) : (
          <ReciterAvatar
            name={reciter.name}
            src={reciter.photoUrl}
            className="h-36 w-36 shrink-0 rounded-full shadow-2xl sm:h-44 sm:w-44"
          />
        )}

        <div className="min-w-0 flex-1">
          {/* Above the name, never part of it. This page is the only place the
              title is shown: elsewhere a reciter's name is a subtitle to a
              track, where a title would crowd the line it shares with the
              surah — and repeating "Sheikh" down a list of twelve turns a mark
              of respect into wallpaper. */}
          {canEdit ? (
            <ReciterHonorific
              reciterId={reciter.id}
              honorific={reciter.honorific}
            />
          ) : (
            reciter.honorific && (
              <p className="text-sm font-medium tracking-wide text-accent">
                {reciter.honorific}
              </p>
            )
          )}
          <div className="mt-0.5 flex items-start justify-center gap-1 sm:justify-start">
            <h1 className="min-w-0 text-3xl font-bold tracking-tight sm:text-4xl">
              {reciter.name}
            </h1>
            {canEdit && (
              <ReciterMenu
                reciterId={reciter.id}
                name={reciter.name}
                trackCount={deleteCount?.total ?? tracks.length}
                draftCount={deleteCount?.drafts ?? 0}
              />
            )}
          </div>
          {reciter.bio && (
            <p className="mt-2 max-w-prose text-sm text-muted">{readableBio(reciter.bio)}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-sm text-muted sm:justify-start">
            <span>
              {tracks.length} {tracks.length === 1 ? "recitation" : "recitations"}
            </span>
            {minutesThisMonth > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex items-center gap-1">
                  <Headphones size={13} />
                  {listenTime(minutesThisMonth)} this month
                </span>
              </>
            )}
          </p>
          {/* Under the name, apart from the playback row below, as on an
              artist's page in Spotify: following is about the person, and
              the row it would join is already full on a phone. */}
          <div className="mt-4 flex justify-center sm:justify-start">
            <FollowButton reciterId={reciter.id} initial={following} />
          </div>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2 sm:gap-3">
        <PlayAllButton tracks={tracks} />
        <ShuffleButton tracks={tracks} />

        {/* Adding is nearly always adding *for somebody*, and the Add tab starts
            with an empty picker that has to be scrolled to their name — worse on
            a phone, where the list is a native wheel. Carrying the id in the URL
            means the form opens on the reciter whose page you tapped from.

            Outlined rather than filled: this is a library action sitting beside
            two playback ones, and the page's one solid button should stay the
            one that starts the audio.

            "Add" on its own below sm: full text plus Pause/Shuffle's own
            widths doesn't fit a phone's row, so all three wrap onto two lines
            — the abbreviation is what keeps them on one. */}
        {canEdit && (
        <Link
          href={`/admin?reciter=${reciter.id}`}
          className="flex min-h-12 items-center gap-2 rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-text transition hover:scale-105 hover:border-accent hover:text-accent sm:px-5"
        >
          <Plus size={16} />
          {/* One element, so the flex gap doesn't open up between the words
              as well as the non-breaking space. */}
          <span>
            Add<span className="hidden sm:inline">&nbsp;recitation</span>
          </span>
        </Link>
        )}
      </div>

      <ScrollToHash />
      {/* Popular, then everything, the way an artist's page opens in Spotify
          (the owner's pick, Nov 2026). Only where there's more than Popular
          would show: a reciter with three recitations would list them twice.
          The five are everyone's plays, testers' included. */}
      {popular.length > 0 && tracks.length > popular.length && (
        <>
          <h2 className="mb-1 px-1 text-xl font-bold tracking-tight">Popular</h2>
          <TrackList tracks={popular} ranked />
          <h2 className="mt-7 mb-1 px-1 text-xl font-bold tracking-tight">All recitations</h2>
        </>
      )}
      <TrackList
        showNumber
        tracks={tracks}
        emptyMessage="No recitations for this reciter yet."
      />

      <ReciterCoverageSection coverage={coverage} />
    </div>
  );
}

/**
 * mp3quran's description of every read it serves is the same transliterated
 * string, "Rewayat Hafs A'n Assem - Murattal", seeded as the bio of the ten
 * reciters streamed from it — read aloud as a raw catalogue field (design
 * review, Nov 2026). Said the way a reader would: the riwayah, then the style.
 * Anything else written as a bio stands as written.
 */
function readableBio(bio: string): string {
  const m = /^Rewayat\s+Hafs\s+A'?n\s+Assem\s*-\s*(\w+)$/i.exec(bio.trim());
  return m ? `Hafs ʿan ʿĀṣim · ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}` : bio;
}

