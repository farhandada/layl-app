"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import TrackArt from "@/components/track-art";
import { usePlayer } from "@/components/player-provider";
import { progressOf, useResumeThenReciter } from "@/components/track-shelf";
import { KAHF } from "@/lib/home-shelves";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The one thing to play, inside Home's night card (components/streak-card.tsx).
 * The owner's picks from mockups/home, Nov 26 2026:
 *
 * - **Every day**: a dark pill with the recitation you were last in, or, for
 *   an account with nothing in progress, something to start with. Only the
 *   play circle is green ("the green is a little overpowering" about a solid
 *   green pill). It replaced a separate resume card under the streak and,
 *   for a brand-new account, the "Welcome to Layl" card above it.
 * - **On Jumu'ah**: Al-Kahf takes the pill's place, and the listener chooses
 *   whose with a wheel of faces. This reverses the one-card Al-Kahf of Nov
 *   20, where the server picked the reciter. "if someone doesn't play any of
 *   it dw about it and just make it super small after that": once it has
 *   been passed over, it is one small line under the everyday pill.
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
  /** Whole recordings of Al-Kahf, one a reciter, while it is due; else empty. */
  kahf: PlayerTrack[];
}) {
  const { current } = usePlayer();
  const passed = useKahfPassed(kahf.length > 0);
  const [reopened, setReopened] = useState(false);
  // Something else was started while the wheel was up: that is passing it over.
  const playingOther = current !== null && current.surahNumber !== KAHF;
  const wheel = kahf.length > 0 && (reopened || (!passed && !playingOther));

  if (wheel) return <KahfWheel tracks={kahf} />;
  return (
    <>
      <PlayPill resume={resume} start={start} />
      {kahf.length > 0 && (
        <button
          type="button"
          onClick={() => setReopened(true)}
          className="-mb-2 flex min-h-11 w-full items-center gap-1.5 px-2.5 text-left text-[12.5px] text-[#a9b6c4] transition active:opacity-60"
        >
          <span className="font-semibold text-text">Al-Kahf</span>
          <span>· Jumu&apos;ah</span>
          <ChevronRight size={15} className="ml-auto" />
        </button>
      )}
    </>
  );
}

const pill =
  "flex h-[60px] w-full items-center gap-3 rounded-full border border-white/[0.09] bg-white/[0.06] pr-2.5 pl-2 text-left transition active:scale-[0.99]";
const playCircle = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-[#04130d]";

function PlayPill({ resume, start }: { resume: PlayerTrack | null; start: PlayerTrack[] }) {
  const { current, isPlaying, toggle, playQueue, lastPositionOf } = usePlayer();
  const resumeThenReciter = useResumeThenReciter();
  // What is sounding now is what the pill is about, whatever Home was drawn
  // with: Home stays mounted while you listen.
  const track = current ?? resume ?? start[0] ?? null;
  if (!track) return null;

  const playing = current?.id === track.id && isPlaying;
  const { partway, label } = progressOf(track, lastPositionOf(track.id));
  const title = trackDisplayTitle(track);
  const play = () => {
    if (current?.id === track.id) return toggle();
    if (resume?.id === track.id) return resumeThenReciter(track);
    // Nothing in progress: the first tap shouldn't end in silence after one
    // surah, so the rest of what was offered queues behind it.
    playQueue(start, 0);
  };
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

/**
 * Whose Al-Kahf: faces in a row, the middle one large, named, and the one a
 * tap plays. A tap on a face to either side, or a sideways swipe, turns the
 * wheel to it. With five or more reciters it goes round; with fewer, the ends
 * are empty.
 *
 * Opens on the first recording the server sent: the one you are partway
 * through, else your most-listened reciter's (getKahfWheel).
 */
function KahfWheel({ tracks }: { tracks: PlayerTrack[] }) {
  const { current, isPlaying, lastPositionOf } = usePlayer();
  const play = useResumeThenReciter();
  const [at, setAt] = useState(0);
  const dragFrom = useRef<number | null>(null);
  const n = tracks.length;
  const round = n >= 5;
  const turn = (by: number) => setAt((i) => (round ? (i + by + n) % n : Math.max(0, Math.min(n - 1, i + by))));
  const slot = (offset: number): PlayerTrack | null => {
    const i = at + offset;
    if (round) return tracks[(i + n) % n];
    return tracks[i] ?? null;
  };

  const middle = tracks[at];
  const playing = current?.id === middle.id && isPlaying;
  const { partway, label } = progressOf(middle, lastPositionOf(middle.id));

  return (
    <div className="border-t border-white/[0.08] pt-3">
      <div className="flex items-baseline gap-2.5 px-2">
        <span className="text-[17px] font-bold tracking-tight">Al-Kahf</span>
        <SurahArabic number={KAHF} className="text-[17px] text-muted" />
        <span className="ml-auto text-[10.5px] font-semibold tracking-[0.16em] text-accent uppercase">Jumu&apos;ah</span>
      </div>
      <div
        className="mt-2 flex h-[92px] touch-pan-y items-center justify-center gap-1.5"
        onPointerDown={(e) => {
          dragFrom.current = e.clientX;
        }}
        onPointerUp={(e) => {
          const from = dragFrom.current;
          dragFrom.current = null;
          if (from === null) return;
          const dx = e.clientX - from;
          if (Math.abs(dx) >= 28) turn(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => {
          dragFrom.current = null;
        }}
      >
        {[-2, -1, 0, 1, 2].map((offset) => {
          const track = slot(offset);
          const far = Math.abs(offset) === 2;
          // The face is 38 or 54px; the button round it is the 44px target.
          const box = far ? "h-11 w-11" : "h-[54px] w-[54px]";
          if (offset === 0) {
            return (
              <button
                key="middle"
                type="button"
                onClick={() => play(middle)}
                aria-label={`${playing ? "Pause" : partway ? "Resume" : "Play"} Al-Kahf, ${middle.reciterName}`}
                className="relative mx-1.5 h-20 w-20 shrink-0 rounded-full shadow-[0_0_0_2px_var(--color-accent),0_0_24px_rgba(52,211,153,0.3)] transition active:scale-[0.97]"
              >
                <ReciterAvatar name={middle.reciterName} src={middle.reciterPhotoUrl} priority className="h-20 w-20 rounded-full text-xl" />
                <span className="absolute -right-0.5 -bottom-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#0b1a2c] bg-accent text-[#04130d]">
                  {playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" className="ml-px" />}
                </span>
              </button>
            );
          }
          if (!track) return <span key={offset} aria-hidden className={`${box} shrink-0`} />;
          return (
            <button
              key={offset}
              type="button"
              onClick={() => turn(offset)}
              aria-label={track.reciterName}
              className={`flex ${box} shrink-0 items-center justify-center rounded-full transition active:scale-95`}
              style={{ opacity: far ? 0.45 : 0.75 }}
            >
              <ReciterAvatar
                name={track.reciterName}
                src={track.reciterPhotoUrl}
                className={`${far ? "h-[38px] w-[38px] text-[11px]" : "h-[54px] w-[54px] text-sm"} rounded-full`}
              />
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 truncate px-2 text-center text-[15px] font-bold">{middle.reciterName}</p>
      <p className="mt-px pb-1 text-center text-[12.5px] text-[#a9b6c4] tabular-nums">{label || " "}</p>
    </div>
  );
}

/** Seen this long ago without being played, the wheel has been passed over. */
const PASSED_AFTER_MS = 10 * 60_000;
const SEEN_KEY = "layl:kahf-seen";

/**
 * Whether this Jumu'ah's wheel was already shown on this phone and left
 * alone. Kept on the phone, not the account: it is about what this screen has
 * already offered. The first sight of it is written down here, and a Home
 * drawn ten minutes or more after that finds it passed over; a wheel that
 * shrank while you were still looking at it would be a wheel you never got
 * to use.
 */
function useKahfPassed(due: boolean): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => {
      if (!due) return false;
      try {
        const week = jumuahKey();
        const [seenWeek, seenAt] = (window.localStorage.getItem(SEEN_KEY) ?? "").split("|");
        if (seenWeek !== week) {
          window.localStorage.setItem(SEEN_KEY, `${week}|${Date.now()}`);
          return false;
        }
        return Date.now() - Number(seenAt) >= PASSED_AFTER_MS;
      } catch {
        // Private browsing: nothing to remember it by, so it stays a wheel.
        return false;
      }
    },
    () => false,
  );
}

const noSubscription = () => () => {};

/** Friday's date for the Jumu'ah this moment belongs to (it begins on Thursday evening). */
function jumuahKey(): string {
  const d = new Date();
  if (d.getDay() === 4) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
