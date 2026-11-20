"use client";

import { useRouter } from "next/navigation";
import { Pause, Play } from "lucide-react";
import ReciterAvatar from "@/components/reciter-avatar";
import { usePlayer } from "@/components/player-provider";
import { TrackCover, useResumeThenReciter } from "@/components/track-shelf";
import { trackDisplayTitle, type PlayerTrack, type ReciterSummary, type SurahMatch } from "@/lib/types";

export type TopResult =
  | { kind: "reciter"; reciter: ReciterSummary }
  | { kind: "surah"; surah: SurahMatch; first: PlayerTrack | null }
  | { kind: "track"; track: PlayerTrack };

/**
 * Which result gets the big card, Spotify's "Top result". The rule is about
 * what was typed: a name that is only a reciter's opens the reciter, a name
 * that is only a surah's opens the surah, and anything matching both — or
 * only recitations, as "maher kahf" does — is the recitation itself.
 */
export function pickTopResult(
  reciters: ReciterSummary[],
  surahs: SurahMatch[],
  tracks: PlayerTrack[],
): TopResult | null {
  if (reciters.length > 0 && surahs.length === 0) return { kind: "reciter", reciter: reciters[0] };
  if (surahs.length > 0 && reciters.length === 0) {
    const surah = surahs[0];
    return { kind: "surah", surah, first: tracks.find((t) => t.surahNumber === surah.number) ?? null };
  }
  if (tracks.length > 0) return { kind: "track", track: tracks[0] };
  return null;
}

/**
 * The big card at the top of results. The card opens the thing (a reciter's
 * page, a surah's); the round green button plays it, as on Spotify: a
 * reciter's recitations in surah order, a surah's first recitation (results
 * are already ordered by what you listen to), or the recitation.
 */
export default function SearchTopResult({
  result,
  onChosen,
}: {
  result: TopResult;
  /** So a tap on the card or its play button is kept in Recent. */
  onChosen: (result: TopResult) => void;
}) {
  const router = useRouter();
  const { current, isPlaying, toggle, playQueue, primePlayback } = usePlayer();
  const resume = useResumeThenReciter();

  const playable = result.kind === "track" ? result.track : result.kind === "surah" ? result.first : null;
  const playing =
    (playable && current?.id === playable.id && isPlaying) ||
    (result.kind === "reciter" && current?.reciterId === result.reciter.id && isPlaying);

  const play = () => {
    onChosen(result);
    if (playable) return resume(playable);
    if (result.kind !== "reciter") return;
    if (current?.reciterId === result.reciter.id) return toggle();
    // Fetched on tap, so iOS has to be told in the tap that a play is coming.
    primePlayback();
    fetch(`/api/reciters/${result.reciter.id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (data?.tracks.length) playQueue(data.tracks, 0);
      })
      .catch(() => {});
  };

  const open = () => {
    onChosen(result);
    if (result.kind === "reciter") router.push(`/reciter/${result.reciter.id}`);
    else if (result.kind === "surah") router.push(`/surah/${result.surah.number}`);
    else play();
  };

  let picture: React.ReactNode;
  let title: string;
  let sub: string;
  if (result.kind === "reciter") {
    picture = (
      <ReciterAvatar
        name={result.reciter.name}
        src={result.reciter.photoUrl}
        className="h-[88px] w-[88px] rounded-full"
      />
    );
    title = result.reciter.name;
    sub = `Reciter · ${result.reciter.trackCount} ${result.reciter.trackCount === 1 ? "recitation" : "recitations"}`;
  } else if (result.kind === "surah") {
    picture = (
      <span
        aria-hidden
        lang="ar"
        dir="rtl"
        className="flex h-[88px] w-[88px] items-center justify-center rounded-xl bg-surface-2 font-arabic text-3xl text-accent"
      >
        {result.surah.arabic}
      </span>
    );
    title = result.surah.name;
    sub = `Surah ${result.surah.number} · ${result.surah.count} ${result.surah.count === 1 ? "recitation" : "recitations"}`;
  } else {
    picture = <TrackCover track={result.track} className="h-[88px] w-[88px] rounded-xl" />;
    title = trackDisplayTitle(result.track);
    sub = `Recitation · ${result.track.reciterName}`;
  }

  return (
    <div className="relative mb-6 rounded-2xl bg-surface p-4">
      <button onClick={open} className="block w-full text-left" aria-label={`Open ${title}`}>
        {picture}
        <span className="mt-3 block truncate pr-16 text-2xl leading-tight font-bold tracking-tight">{title}</span>
        <span className="mt-1 block truncate pr-16 text-sm text-muted">{sub}</span>
      </button>
      {(playable || result.kind === "reciter") && (
        <button
          onClick={play}
          aria-label={playing ? `Pause ${title}` : `Play ${title}`}
          className="absolute right-4 bottom-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-black transition active:scale-95"
        >
          {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </button>
      )}
    </div>
  );
}
