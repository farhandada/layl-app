"use client";

import { Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { TrackCover } from "@/components/track-shelf";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The first thing a brand-new account sees on Home: one card, one tap (the
 * owner's pick over an intro of three screens and over nothing, Nov 2026,
 * ahead of the first testers). Its one action is playing a recitation, also
 * their pick, because five minutes of listening is what starts a streak and
 * the streak is what Layl is for.
 *
 * It plays what everyone plays most and queues the rest of that row behind
 * it, so the first tap doesn't end in silence after one surah.
 *
 * Gone for good once the account has played anything — the server stops
 * sending it (getHasNeverListened). It also steps aside the moment something
 * is playing here, because Home is kept on the phone and redrawn later
 * (staleTimes, the worker's copy): without that it would sit above the streak
 * it had just started until the next refresh.
 */
export default function WelcomeCard({ tracks }: { tracks: PlayerTrack[] }) {
  const { current, playQueue } = usePlayer();
  const first = tracks[0];
  if (!first || current) return null;
  return (
    <button
      onClick={() => playQueue(tracks, 0)}
      aria-label={`Play ${trackDisplayTitle(first)}, ${first.reciterName}`}
      className="relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/20 via-surface to-surface p-4 text-left transition active:scale-[0.99]"
    >
      <TrackCover track={first} eager className="h-16 w-16 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        {/* Says nothing about the streak or its five minutes: the streak card
            is the next thing down and says exactly that. The first draft
            read "Start your streak" directly above "Start a streak". */}
        <span className="block text-[11px] font-semibold tracking-[0.18em] text-accent uppercase">Welcome to Layl</span>
        <span className="mt-0.5 block text-lg leading-tight font-semibold">Start listening</span>
        <span className="mt-0.5 block truncate text-sm text-muted">{trackDisplayTitle(first)}</span>
        <span className="block truncate text-sm text-muted">{first.reciterName}</span>
      </span>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-black">
        <Play size={20} fill="currentColor" className="ml-0.5" />
      </span>
    </button>
  );
}
