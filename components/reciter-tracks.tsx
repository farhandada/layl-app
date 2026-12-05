"use client";

import ShowAll from "@/components/show-all";
import TrackList from "@/components/track-list";
import {
  FullPartialChips,
  useFullPartial,
} from "@/components/full-partial-filter";
import type { PlayerTrack } from "@/lib/types";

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
export default function ReciterTracks({ tracks, markNew = true }: { tracks: PlayerTrack[]; markNew?: boolean }) {
  const { kind, setKind, both, shown } = useFullPartial(tracks);

  return (
    <>
      {both && <FullPartialChips kind={kind} setKind={setKind} />}
      <ShowAll count={shown.length} visible={10} openOnPrefix="track-">
        <TrackList
          markNew={markNew}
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
