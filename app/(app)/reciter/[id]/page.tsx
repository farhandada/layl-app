import BackButton from "@/components/back-button";
import { listenTime } from "@/lib/listen-time";
import { getRole } from "@/lib/session-role";
import ScrollToHash from "@/components/scroll-to-hash";
import ReciterBand from "@/components/reciter-band";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Headphones, Plus } from "lucide-react";
import ReciterCoverageSection from "@/components/reciter-coverage";
import ReciterHonorific from "@/components/reciter-honorific";
import ReciterMenu from "@/components/reciter-menu";
import ReciterPhotoUpload from "@/components/reciter-photo-upload";
import TrackList from "@/components/track-list";
import ReciterTracks from "@/components/reciter-tracks";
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
    <div data-page className="page-push relative mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      {/* The header is a band, not a round photo over a centred name (the
          owner's picks, Nov 30 2026, mockups/reciter-page: 3A with a photo,
          N3-1 without): the picture runs edge to edge and fades into the
          page, the name sits on it at the left, and one row of buttons
          follows. Taller and lighter since (option 1 of band.png): the
          name sits under the face, and five Popular rows still fit. */}
      <ReciterBand name={reciter.name} photoUrl={reciter.bandPhotoUrl ?? reciter.photoUrl} />

      <div className="relative z-10 flex items-start justify-between">
        <BackButton fallback="/reciters" />
        {/* The owner's two writes that had a place in the old header: the
            photo was its own button, and Add sat in the playback row, which
            is full now. A listener sees neither (proxy.ts refuses both). */}
        {canEdit && (
          <div className="-mr-2 ml-auto flex">
            <ReciterPhotoUpload
              reciterId={reciter.id}
              name={reciter.name}
              photoUrl={reciter.photoUrl}
            />
            {/* Carrying the id means the Add form opens on this reciter
                instead of an empty picker. */}
            <Link
              href={`/admin?reciter=${reciter.id}`}
              aria-label="Add recitation"
              className="flex h-12 w-12 items-center justify-center rounded-full text-text"
            >
              <Plus size={22} />
            </Link>
          </div>
        )}
      </div>

      <header className="relative z-10 mb-4 flex min-h-[14.5rem] flex-col justify-end">
        {/* Above the name, never part of it. This page is the only place the
            title is shown: elsewhere a reciter's name is a subtitle to a
            track, where a title would crowd the line it shares with the
            surah — and repeating "Sheikh" down a list of twelve turns a mark
            of respect into wallpaper. */}
        {canEdit ? (
          <div className="-mb-2 -ml-2">
            <ReciterHonorific reciterId={reciter.id} honorific={reciter.honorific} />
          </div>
        ) : (
          reciter.honorific && (
            <p className="text-sm font-medium tracking-wide text-accent">{reciter.honorific}</p>
          )
        )}
        <div className="mt-0.5 flex items-start gap-1">
          <h1 className="min-w-0 text-[1.75rem] font-extrabold leading-[1.1] tracking-tight sm:text-4xl">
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
        {/* text-text/80, not muted: over a photograph the grey went to mud.
            Two lines, each whole: on one wrapping line the listening time
            dropped to a second row and left a "·" hanging at the end of the
            first (seen at 393pt). */}
        <div className="mt-1 space-y-0.5 text-[13px] text-text/80">
          {reciter.bio && <p>{readableBio(reciter.bio)}</p>}
          <p className="flex items-center gap-x-1.5">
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
        </div>
      </header>

      {/* One row: play, shuffle, follow. Play all takes the room that's left,
          so the row is the page's width whatever Follow reads. */}
      <div className="@container relative z-10 mb-5">
        <div className="flex items-center gap-2">
          <PlayAllButton tracks={tracks} className="min-w-0 flex-1 md:flex-none md:px-8" />
          <ShuffleButton tracks={tracks} collapsible />
          <FollowButton reciterId={reciter.id} initial={following} compact />
        </div>
      </div>

      <ScrollToHash />
      {/* Popular, then everything, the way an artist's page opens in Spotify
          (the owner's pick, Nov 2026). Only where there's more than Popular
          would show: a reciter with three recitations would list them twice.
          The five are everyone's plays, testers' included. */}
      {popular.length > 0 && tracks.length > popular.length && (
        <>
          <h2 className="mb-1 px-1 text-xl font-bold tracking-tight">Popular</h2>
          <TrackList tracks={popular} ranked markFull />
          <h2 className="mt-7 mb-1 px-1 text-xl font-bold tracking-tight">All recitations</h2>
        </>
      )}
      <ReciterTracks tracks={tracks} />

      <ReciterCoverageSection coverage={coverage} owner={canEdit} />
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

