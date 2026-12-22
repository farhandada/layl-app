import BackButton from "@/components/back-button";
import { getRole } from "@/lib/session-role";
import { listenTime } from "@/lib/listen-time";
import ScrollToHash from "@/components/scroll-to-hash";
import ReciterBand, { ReciterCover } from "@/components/reciter-band";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import ReciterCoverageSection from "@/components/reciter-coverage";
import ReciterHonorific from "@/components/reciter-honorific";
import ReciterMenu from "@/components/reciter-menu";
import ReciterPhotoUpload from "@/components/reciter-photo-upload";
import TrackList from "@/components/track-list";
import ReciterTracks from "@/components/reciter-tracks";
import { tooManyNew } from "@/lib/new-track";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { addressOf } from "@/lib/honorifics";
import {
  getReciter,
  getReciterCoverage,
  getReciterDeleteCount,
  getReciterLastPlayed,
  getReciterMinutesThisMonth,
  getPopularReciterTracks,
  getReciterTracks,
  isFollowing,
} from "@/lib/queries";
import FollowButton from "@/components/follow-button";
import ReciterPlace from "@/components/reciter-place";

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

  const [reciter, tracks, coverage, minutesThisMonth, deleteCount, following, popular, lastPlayed] = await Promise.all([
    getReciter(id),
    getReciterTracks(id),
    getReciterCoverage(id),
    getReciterMinutesThisMonth(id),
    // Only the owner has the menu that needs it.
    canEdit ? getReciterDeleteCount(id) : null,
    isFollowing(id),
    getPopularReciterTracks(id),
    // Your own last recitation of theirs, for Continue.
    getReciterLastPlayed(id),
  ]);

  if (!reciter) notFound();
  // A reciter whose recitations went live in one go: every row would say New.
  const markNew = !tooManyNew(tracks);

  return (
    <div data-page className="page-push relative mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      {/* The header: a blur of the photo behind, the photo itself as a sharp
          square, the name under it at the left, and one row of buttons (the
          owner's pick, B of mockups/reciter-profile/hero.png, Nov 30 2026;
          components/reciter-band.tsx has what it replaced). With no photo
          the header keeps its height, the initials faint behind the name. */}
      <ReciterBand name={reciter.name} photoUrl={reciter.photoUrl} />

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

      {/* Centred under the photo, which is centred itself (the owner, Nov 30
          2026: "could we center it a little bit"; 1 of
          mockups/reciter-profile/centered.png). */}
      <header className={`relative z-10 mb-4 flex flex-col items-center justify-end text-center ${reciter.photoUrl ? "" : "min-h-[14.5rem]"}`}>
        {/* The owner's photo is a button too: a tap opens Replace and
            Remove, as the camera above does; with no photo, a tap on the
            initials picks one. */}
        {canEdit ? (
          <ReciterPhotoUpload reciterId={reciter.id} name={reciter.name} photoUrl={reciter.photoUrl} cover />
        ) : (
          reciter.photoUrl && <ReciterCover name={reciter.name} photoUrl={reciter.photoUrl} />
        )}
        {/* Above the name, never part of it. This page is the only place the
            title is shown: elsewhere a reciter's name is a subtitle to a
            track, where a title would crowd the line it shares with the
            surah — and repeating "Sheikh" down a list of twelve turns a mark
            of respect into wallpaper.
            In spaced capitals and gold, so it is seen: the owner wanted it
            to "pop out a little bit more", picked the larger capitals (2 of
            mockups/reciter-profile/title.png) with no lines either side,
            then the gold of 3. The gold went the same day ("doesn't fit"):
            of gold, green, white and grey (mockups/reciter-profile/
            header-v2.png) the owner picked the quiet grey, leaving green to
            the listening figure and the play button. One colour for every
            title alike: a colour per title would rank the reciters. The left padding is the letter
            spacing, which CSS adds after the last letter too, so the word
            is centred on its letters. */}
        {canEdit ? (
          <div className="-mb-2">
            <ReciterHonorific reciterId={reciter.id} honorific={reciter.honorific} />
          </div>
        ) : (
          reciter.honorific && (
            <p className="mb-1 pl-[0.28em] text-[13.5px] font-bold uppercase tracking-[0.28em] text-text/55">{reciter.honorific}</p>
          )
        )}
        <div className="mt-0.5 flex items-start justify-center gap-1">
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
        {/* text-text/80, not muted: over the picture's blur the grey went
            to mud. */}
        {reciter.bio && <p className="mt-1 text-[13px] text-text/80">{readableBio(reciter.bio)}</p>}
        {/* Two figures side by side, large: how much there is, and how much
            of it you have heard this month, in green (the owner's pick, 3 of
            mockups/reciter-profile/listened.png, Nov 30 2026; it was one
            grey line, "114 recitations · 2 min this month"). The labels
            are 13px, medium, brighter than the old 12px grey (4 of
            header-v2.png, Nov 30). It was counted
            up on open too; the owner turned that down the same day, so it
            stands still. The second stays at 0: a header that changes shape
            on the first play of a month would read as something missing
            before it. */}
        <dl className="mt-3 flex justify-center gap-7">
          <div>
            <dd className="text-2xl font-extrabold leading-none tracking-tight tabular-nums">{tracks.length}</dd>
            <dt className="mt-1.5 text-[13px] font-medium text-text/80">{tracks.length === 1 ? "recitation" : "recitations"}</dt>
          </div>
          <div>
            <dd className="text-2xl font-extrabold leading-none tracking-tight tabular-nums text-accent">
              {listenTime(minutesThisMonth)}
            </dd>
            <dt className="mt-1.5 text-[13px] font-medium text-text/80">listened this month</dt>
          </div>
        </dl>
      </header>

      {/* Follow, shuffle, and one round play at the right, where the thumb
          is: an artist's page in Spotify, the owner's pick (1 of
          mockups/reciter-profile/buttons2.png, Nov 30 2026) once Follow was
          to be seen first and Play all, which a tap on the first row also
          does, no longer the row's widest thing. It was a wide green Play
          all, then Shuffle and Follow outlined. */}
      <div className="relative z-10 mb-5 flex items-center gap-1">
        <FollowButton reciterId={reciter.id} reciterName={reciter.name} initial={following} />
        <ShuffleButton tracks={tracks} quiet />
        <PlayAllButton tracks={tracks} round className="ml-auto" />
      </div>

      {/* Your bookmark in this reciter (components/reciter-place.tsx). */}
      <ReciterPlace tracks={tracks} last={lastPlayed} />

      <ScrollToHash />
      {/* Popular, then everything, the way an artist's page opens in Spotify
          (the owner's pick, Nov 2026). Only where there's more than Popular
          would show: a reciter with three recitations would list them twice.
          The five are everyone's plays, testers' included. Both lists are
          the same row: the surah's number, then the reciter's photo. Popular
          showed its place, 1-5, in that column until Dec 1 2026, where it
          read as the surah's number (pick 1 of
          mockups/reciter-profile/popular-rank.png). */}
      {popular.length > 0 && tracks.length > popular.length && (
        <>
          <h2 className="mb-1 px-1 text-xl font-bold tracking-tight">Popular</h2>
          <TrackList tracks={popular} showNumber roomy markFull markNew={markNew} />
          <h2 className="mt-7 mb-1 px-1 text-xl font-bold tracking-tight">All recitations</h2>
        </>
      )}
      <ReciterTracks tracks={tracks} markNew={markNew} />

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

