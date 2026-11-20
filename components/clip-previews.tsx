import PrefetchLink from "@/components/prefetch-link";
import type { FeedClip } from "@/lib/clip-feed";
import { surahArtUrl } from "@/lib/surah-art";

/**
 * Home's Discover: a few passages from the swipe feed, each a tall card that
 * opens the feed on that passage (the owner's pick, Nov 2026, in place of a
 * row of reciters nobody had asked about). Tall, because that is the shape of
 * what a tap opens.
 *
 * A link and not a play button: audio starts in the feed, on the tap there,
 * so a card here never has to be the thing iOS counts as the gesture.
 */
export default function ClipPreviews({ clips }: { clips: FeedClip[] }) {
  return (
    <ul className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-8 md:scroll-px-8 md:px-8">
      {clips.map((clip) => {
        const { track } = clip;
        const picture = track.reciterPhotoUrl ?? track.coverUrl ?? (track.surahNumber ? surahArtUrl(track.surahNumber) : null);
        const range = clip.ayahFrom === clip.ayahTo ? `${clip.ayahFrom}` : `${clip.ayahFrom}–${clip.ayahTo}`;
        return (
          <li key={clip.id} className="w-36 shrink-0 snap-start">
            <PrefetchLink
              href={`/discover?t=${track.id}&a=${clip.ayahFrom}`}
              className="relative flex aspect-[3/4] flex-col justify-between overflow-hidden rounded-2xl bg-surface p-3 active:opacity-80"
            >
              {picture && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={picture}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-[3px]"
                />
              )}
              <span className="absolute inset-0 bg-gradient-to-b from-bg/40 via-bg/50 to-bg/90" />
              {/* The passage's opening words: what you'd be swiping to. */}
              <span
                aria-hidden
                dir="rtl"
                lang="ar"
                className="font-arabic relative line-clamp-3 text-right text-[17px] leading-[1.9] text-text/90"
              >
                {clip.ayat[0]?.text}
              </span>
              <span className="relative">
                <span className="block truncate text-[13px] font-semibold">
                  {track.surahName ?? track.title} {range}
                </span>
                <span className="block truncate text-xs text-muted">{track.reciterName}</span>
              </span>
            </PrefetchLink>
          </li>
        );
      })}
    </ul>
  );
}
