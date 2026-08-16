import { notFound } from "next/navigation";
import { Headphones } from "lucide-react";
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
  getReciterMinutesThisMonth,
  getReciterTracks,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const reciter = await getReciter(id);
  return {
    title: reciter
      ? `${addressOf(reciter.name, reciter.honorific)} · Recitations`
      : "Recitations",
  };
}

export default async function ReciterPage({ params }: Props) {
  const { id } = await params;

  const [reciter, tracks, coverage, minutesThisMonth] = await Promise.all([
    getReciter(id),
    getReciterTracks(id),
    getReciterCoverage(id),
    getReciterMinutesThisMonth(id),
  ]);

  if (!reciter) notFound();

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 md:px-8 md:pt-10">
      <header className="mb-8 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <ReciterPhotoUpload
          reciterId={reciter.id}
          name={reciter.name}
          photoUrl={reciter.photoUrl}
        />

        <div className="min-w-0 flex-1">
          {/* Above the name, never part of it. This page is the only place the
              title is shown: elsewhere a reciter's name is a subtitle to a
              track, where a title would crowd the line it shares with the
              surah — and repeating "Sheikh" down a list of twelve turns a mark
              of respect into wallpaper. */}
          <ReciterHonorific
            reciterId={reciter.id}
            honorific={reciter.honorific}
          />
          <div className="mt-0.5 flex items-start justify-center gap-1 sm:justify-start">
            <h1 className="min-w-0 text-3xl font-bold tracking-tight sm:text-4xl">
              {reciter.name}
            </h1>
            <ReciterMenu
              reciterId={reciter.id}
              name={reciter.name}
              trackCount={tracks.length}
            />
          </div>
          {reciter.bio && (
            <p className="mt-2 max-w-prose text-sm text-muted">{reciter.bio}</p>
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
                  {minutesThisMonth} min this month
                </span>
              </>
            )}
          </p>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <PlayAllButton tracks={tracks} />
        <ShuffleButton tracks={tracks} />
      </div>

      <TrackList
        tracks={tracks}
        emptyMessage="No recitations for this reciter yet."
      />

      <ReciterCoverageSection coverage={coverage} />
    </div>
  );
}
