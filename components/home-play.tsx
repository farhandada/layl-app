"use client";

import Link from "next/link";
import { ChevronRight, Pause, Play } from "lucide-react";
import SurahArabic from "@/components/surah-arabic";
import TrackArt from "@/components/track-art";
import { usePlayer } from "@/components/player-provider";
import { progressOf, useHeardOf, useResumeThenReciter } from "@/components/track-shelf";
import { KAHF } from "@/lib/home-shelves";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The one thing to play, inside Home's night card (components/streak-card.tsx).
 *
 * - **Every day**: a dark pill with the recitation you were last in, or, for
 *   an account with nothing in progress, something to start with. Only the
 *   play circle is green ("the green is a little overpowering" about a solid
 *   green pill). The owner's pick from mockups/home, Nov 26 2026; it replaced
 *   a separate resume card under the streak and, for a brand-new account,
 *   the "Welcome to Layl" card above it.
 * - **On Jumu'ah**: one more line under the pill, "Surah Al-Kahf", which
 *   opens the surah's page with every reciter on it (option 1 of
 *   mockups/home/part-kahf-entry, the owner's pick, Nov 27 2026). For a day
 *   Al-Kahf took the pill's place with a wheel of reciters' faces to turn;
 *   the owner: "I don't like the sort of concept at all … when you swipe,
 *   it's too not intuitive. Also, it's just way too big." Choosing whose is
 *   the surah page's job, and it already does it.
 */
export default function HomePlay({
  resume,
  start,
  kahf,
}: {
  /** The recitation this account was last in, if any. */
  resume: PlayerTrack | null;
  /** What to offer with nothing in progress, first one named, the rest queued behind it. */
  start: PlayerTrack[];
  /** Al-Kahf is due this Jumu'ah and not yet heard (getKahfDue). */
  kahf: boolean;
}) {
  return (
    <>
      <PlayPill resume={resume} start={start} />
      {kahf && (
        // A link, so it is a real navigation with Back behind it. The name is
        // plain, not gold ("you don't have to make Al-Kahf gold"): green
        // stays the one accent in this card.
        <Link
          href={`/surah/${KAHF}`}
          className="mt-2.5 -mb-1.5 flex min-h-12 items-center gap-2.5 border-t border-white/[0.08] pr-1.5 pl-2.5 transition active:opacity-60"
        >
          <span className="text-[15px] font-bold tracking-tight">Surah Al-Kahf</span>
          <SurahArabic number={KAHF} className="text-[19px] text-[#a9b6c4]" />
          <span className="ml-auto text-[10.5px] font-semibold tracking-[0.16em] text-accent uppercase">Jumu&apos;ah</span>
          <ChevronRight size={18} className="shrink-0 text-[#8b96a3]" />
        </Link>
      )}
    </>
  );
}

export const pill =
  "flex h-[60px] w-full items-center gap-3 rounded-full border border-white/[0.09] bg-white/[0.06] pr-2.5 pl-2 text-left transition active:scale-[0.99]";
export const playCircle = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-[#04130d]";

/**
 * The pill's track and its tap, for anything else that starts the same
 * recitation (Restore, components/streak-card.tsx).
 */
export function usePlayFirst(resume: PlayerTrack | null, start: PlayerTrack[]) {
  const { current, toggle, playQueue } = usePlayer();
  const resumeThenReciter = useResumeThenReciter();
  // What is sounding now is what the pill is about, whatever Home was drawn
  // with: Home stays mounted while you listen.
  const track = current ?? resume ?? start[0] ?? null;
  const play = () => {
    if (!track) return;
    if (current?.id === track.id) return toggle();
    if (resume?.id === track.id) return resumeThenReciter(track);
    // Nothing in progress: the first tap shouldn't end in silence after one
    // surah, so the rest of what was offered queues behind it.
    playQueue(start, 0);
  };
  return { track, play };
}

export function PlayPill({ resume, start }: { resume: PlayerTrack | null; start: PlayerTrack[] }) {
  const { current, isPlaying } = usePlayer();
  const heardOf = useHeardOf();
  const { track, play } = usePlayFirst(resume, start);
  if (!track) return null;

  const playing = current?.id === track.id && isPlaying;
  const { heard, length } = heardOf(track);
  const { partway, label } = progressOf(track, heard, length);
  const title = trackDisplayTitle(track);
  return (
    <button
      type="button"
      onClick={play}
      aria-label={`${playing ? "Pause" : partway ? "Resume" : "Play"} ${title}, ${track.reciterName}${label ? `, ${label}` : ""}`}
      className={pill}
    >
      <TrackArt track={track} small eager className="h-11 w-11 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[16px] font-bold tracking-tight">
          {playing ? title : `${partway ? "Resume" : "Play"} ${title}`}
        </span>
        <span className="mt-0.5 block truncate text-[12.5px] text-[#a9b6c4] tabular-nums">
          {track.reciterName}
          {label ? ` · ${label}` : ""}
        </span>
      </span>
      <span className={playCircle}>
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
      </span>
    </button>
  );
}
