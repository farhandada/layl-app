"use client";

import { usePollWhileHere } from "@/components/use-poll-while-here";

/**
 * How often an open board re-reads the others' minutes: the pace each phone
 * reports at (REPORT_INTERVAL_MS), so a friend's minute shows within about
 * 15s of being reported. It was 30s through router.refresh(), which re-drew
 * the whole screen and emptied the router's cache each time; now it is the
 * board alone, as JSON (app/api/circles/[id]/board).
 */
const EVERY_MS = 15_000;

/**
 * The board's "Live" mark, and what keeps it true: `load` re-reads the
 * board while it is on show (usePollWhileHere says when it stops asking).
 * Your own row counts along between reads (withLiveSeconds).
 */
export default function LiveRefresh({ load }: { load: () => void }) {
  usePollWhileHere(load, EVERY_MS);
  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold text-accent">
      <span className="h-[7px] animate-pulse w-[7px] rounded-full bg-accent" aria-hidden />
      Live
    </span>
  );
}
