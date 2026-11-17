"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

export default function ContinueListening({
  tracks,
}: {
  tracks: PlayerTrack[];
}) {
  const { playQueue, current, isPlaying, toggle, continueAfter, lastPositionOf } = usePlayer();

  if (tracks.length === 0) return null;

  const [first, ...rest] = tracks;
  const play = (track: PlayerTrack) => {
    if (current?.id === track.id) return toggle();
    // Started in the tap itself, which is what iOS asks of a play; what
    // follows is fetched behind it. Until Nov 2026 a resumed recitation
    // played alone and ended in silence. Now the same reciter's next surahs
    // follow it, the way an album carries on — the user's pick over stopping
    // or moving on to the next half-finished recitation. A failed fetch
    // costs only that: it ends where it used to.
    // The position this phone last heard beats the one Home was drawn with:
    // Home stays mounted while you listen, so going back to a card you'd
    // listened on from 2:00 to 12:00 restarted it at 2:00.
    playQueue([track], 0, lastPositionOf(track.id) ?? track.resumePositionSeconds ?? 0);
    fetch(`/api/reciters/${track.reciterId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (!data) return;
        continueAfter(track.id, followingSurahs(track, data.tracks));
      })
      .catch(() => {});
  };

  return (
    <>
      <ResumeHero
        track={first}
        playing={current?.id === first.id && isPlaying}
        onPlay={() => play(first)}
      />
      {rest.length > 0 && (
        <>
          {/* Its own heading: straight under the big card, the strip read
              as more of the same thing rather than other recitations. */}
          <h3 className="mt-6 text-sm font-semibold text-muted">Also in progress</h3>
          <ResumeStrip tracks={rest} current={current} isPlaying={isPlaying} onPlay={play} />
        </>
      )}
    </>
  );
}

/**
 * What comes after `track` in its reciter's recitations, in Qur'an order:
 * later surahs, and later parts of the same surah where a long one is split
 * (Al-Baqarah 1-53, then 54-…). Sorted here rather than trusted from the
 * server, which orders a surah's parts by title, and "(100-" sorts before
 * "(54-". A track with no surah has no "next", so nothing follows it.
 */
function followingSurahs(track: PlayerTrack, tracks: PlayerTrack[]): PlayerTrack[] {
  const surah = track.surahNumber;
  if (!surah) return [];
  const end = track.ayahEnd ?? Infinity;
  return tracks
    .filter(
      (t) =>
        t.id !== track.id &&
        t.surahNumber !== null &&
        (t.surahNumber > surah || (t.surahNumber === surah && (t.ayahStart ?? 0) > end)),
    )
    .sort((a, b) => a.surahNumber! - b.surahNumber! || (a.ayahStart ?? 0) - (b.ayahStart ?? 0));
}

/** What's left of a track, as the card says it: time left, or how far in. */
function progressOf(track: PlayerTrack) {
  const position = track.resumePositionSeconds ?? 0;
  const total = track.durationSeconds || 0;
  const percent = total > 0 ? Math.min((position / total) * 100, 100) : 0;
  const remaining = total > 0 ? Math.max(total - position, 0) : 0;
  // Duration is unknown until the track has been played once.
  const label =
    total > 0 ? (remaining > 0 ? `${formatTime(remaining)} left` : "Almost done") : `${formatTime(position)} in`;
  return { percent, label };
}

/**
 * The recitation you were last in, full width, at the top of Home.
 *
 * Home is opened, almost every time, to carry on with one recitation — and
 * until Nov 2026 that one sat in a strip of six same-size cards, under a
 * bright "Shuffle library" pill that out-shouted it (Impeccable's critique of
 * Home put this first). So the most recent gets the page's one large play
 * button, and the rest stay in the strip below it. The whole card is the
 * target, not only the button: a thumb lands anywhere on it.
 */
function ResumeHero({
  track,
  playing,
  onPlay,
}: {
  track: PlayerTrack;
  playing: boolean;
  onPlay: () => void;
}) {
  const { percent, label } = progressOf(track);
  return (
    <button
      onClick={onPlay}
      className="group flex w-full items-center gap-4 rounded-2xl bg-surface p-3 text-left transition active:scale-[0.99]"
      aria-label={`${playing ? "Pause" : "Resume"} ${trackDisplayTitle(track)}, ${label}`}
    >
      <Cover track={track} eager className="h-[88px] w-[88px] shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-base leading-snug font-semibold">
          {trackDisplayTitle(track)}
        </span>
        <SurahArabic number={track.surahNumber} className="mt-1 block text-left text-lg text-muted" />
        <span className="mt-0.5 block truncate text-sm text-muted">{track.reciterName}</span>
        <span className="mt-3 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
          <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
        </span>
        <span className="mt-1.5 block text-xs text-muted tabular-nums">{label}</span>
      </span>
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent text-black transition group-hover:scale-105">
        {playing ? (
          <Pause size={22} fill="currentColor" />
        ) : (
          <Play size={22} fill="currentColor" className="ml-0.5" />
        )}
      </span>
    </button>
  );
}

function Cover({ track, eager, className }: { track: PlayerTrack; eager: boolean; className: string }) {
  return track.coverUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={track.coverUrl}
      alt=""
      /*
       * The top of home, so these are the one set of pictures on the page
       * worth fetching eagerly — see the `priority` note in
       * components/reciter-avatar.tsx. The hero and the first of the strip
       * are in view on a phone; the rest is scrolled to.
       */
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={`${className} object-cover`}
    />
  ) : (
    <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} priority={eager} className={className} />
  );
}

function ResumeStrip({
  tracks,
  current,
  isPlaying,
  onPlay,
}: {
  tracks: PlayerTrack[];
  current: PlayerTrack | null;
  isPlaying: boolean;
  onPlay: (track: PlayerTrack) => void;
}) {
  return (
    // Horizontal scroll keeps this to one row however many are queued up.
    //
    // `scroll-px` has to match the padding. The strip bleeds to both screen
    // edges and holds its inset as padding, but a snap position is measured
    // against the scrollport, which starts outside that padding — so the
    // mandatory snap on load pulled the first card flush to the edge of the
    // screen and ate the inset, leaving it out of line with the heading above
    // it. Scroll padding is what moves the snap line in to meet it.
    <ul className="-mx-4 mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8">
      {tracks.map((track, i) => {
        const { percent, label } = progressOf(track);
        const isCurrent = current?.id === track.id;

        return (
          // Narrow enough that a third card peeks in at the right edge on a
          // phone — at w-40 two filled the row exactly and the strip read as
          // static, hiding the fact that it scrolls.
          <li key={track.id} className="w-32 shrink-0 snap-start">
            <button
              onClick={() => onPlay(track)}
              className="group w-full text-left"
              aria-label={
                isCurrent && isPlaying
                  ? `Pause ${trackDisplayTitle(track)}`
                  : `Resume ${trackDisplayTitle(track)}`
              }
            >
              <span className="relative block">
                <Cover track={track} eager={i === 0} className="aspect-square w-full rounded-xl" />

                <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-accent text-black shadow-lg transition group-hover:scale-105">
                  {isCurrent && isPlaying ? (
                    <Pause size={15} fill="currentColor" />
                  ) : (
                    <Play size={15} fill="currentColor" className="ml-0.5" />
                  )}
                </span>
              </span>

              <span className="mt-2 block truncate text-sm font-medium">
                {trackDisplayTitle(track)}
              </span>
              {/* Its own line here: beside the title, in a 128px card, it cut
                  "Al-Baqarah (1-53)" down to "Al-Baqarah (…". */}
              <SurahArabic number={track.surahNumber} className="mt-0.5 block text-left text-base text-muted" />
              <span className="block truncate text-xs text-muted">
                {track.reciterName}
              </span>

              <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
                <span
                  className="block h-full bg-accent"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="mt-1 block text-xs text-muted tabular-nums">{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
