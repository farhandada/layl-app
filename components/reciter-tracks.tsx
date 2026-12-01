"use client";

import { useState } from "react";
import ShowAll from "@/components/show-all";
import TrackList from "@/components/track-list";
import { shownAsWholeSurah } from "@/lib/surahs";
import type { PlayerTrack } from "@/lib/types";

type Kind = "all" | "full" | "partial";

const LABELS: Record<Kind, string> = {
  all: "All",
  full: "Full surahs",
  partial: "Partial",
};

/**
 * A reciter's recitations: the first ten, then Show all, with a choice of
 * whole surahs or passages where the reciter has both (the owner, Nov 30
 * 2026: "a feature that would allow them to just show full surah").
 *
 * A filter and not a re-sort ("full on top and partial at the bottom" was the
 * other idea): the list is in the Qur'an's order, which sorting by kind would
 * scramble. The filter gives both halves on their own instead.
 *
 * Every row is the same row, a picture and a title, whether the surah has one
 * recording or five (the owner, Nov 30 2026, late: "we don't have to
 * differentiate", then option 3 of mockups/reciter-profile/rows.png, after an
 * artist's releases in Spotify). The picture is the recitation's cover, else
 * the reciter's photo, else the surah's tile (TrackArt). It replaced, the same
 * day, a raised card around a surah in several recordings, with a passage's
 * ayat in a column at the right: the ayat are in the title's brackets again.
 * The surah's number went too and came back an hour later, left of the
 * picture ("should we?", then 1 of mockups/reciter-profile/numbers.png).
 *
 * What plays after a tapped row is the rest of the list as filtered — under
 * Full surahs, whole surahs only — because TrackList queues its own rows.
 * The chips are left out for a reciter who has only one kind: three buttons
 * that all show the same list are noise.
 */
export default function ReciterTracks({ tracks }: { tracks: PlayerTrack[] }) {
  const [kind, setKind] = useState<Kind>("all");

  // As TrackList marks them: a guess or a draft is never listed as full.
  const full = tracks.filter(shownAsWholeSurah);
  const partial = tracks.filter((t) => !shownAsWholeSurah(t));
  const both = full.length > 0 && partial.length > 0;
  const shown = !both || kind === "all" ? tracks : kind === "full" ? full : partial;

  return (
    <>
      {both && (
        <div className="mb-1 mt-2 flex gap-2 px-1">
          {(["all", "full", "partial"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              data-spring
              className={`flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
                kind === k
                  ? "border-transparent bg-text text-bg"
                  : "border-border text-muted"
              }`}
            >
              {LABELS[k]}
            </button>
          ))}
        </div>
      )}
      <ShowAll count={shown.length} visible={10} openOnPrefix="track-">
        <TrackList
          showNumber
          roomy
          markFull
          tracks={shown}
          emptyMessage="No recitations for this reciter yet."
        />
      </ShowAll>
    </>
  );
}
