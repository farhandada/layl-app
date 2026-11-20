import BackButton from "@/components/back-button";
import { notFound } from "next/navigation";
import SurahTrackList from "@/components/surah-track-list";
import ShuffleButton from "@/components/shuffle-button";
import SurahPlayButton from "@/components/surah-play-button";
import { getMyReciterRank, getSurahTracks } from "@/lib/queries";
import { SURAH_AYAH_COUNTS, SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ n: string }> };

/** Behind every reciter you follow or listen to; a number, so two unranked compare equal. */
const UNRANKED = 1_000_000;

function surahNumber(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 114 ? n : null;
}

export async function generateMetadata({ params }: Props) {
  const n = surahNumber((await params).n);
  return { title: n ? `${SURAH_NAMES[n - 1]} · Layl` : "Layl" };
}

/**
 * One surah, every reciter who recorded it — reached from the grid on Search.
 * The reciter's page answers "what has he recited"; this answers the
 * question asked the other way round, which is how a night's listening
 * usually starts: Al-Mulk before sleep, Al-Kahf on a Friday, then whose.
 *
 * Play, and no Play all: playing every reciter's Al-Kahf back to back is the
 * one thing nobody opens this page to do. Play starts the first recording —
 * your reciters come first (the ones you follow, then who you listen to
 * most, the owner's pick, Nov 2026) — and Shuffle is a way to hear one you
 * don't usually pick.
 */
export default async function SurahPage({ params }: Props) {
  const n = surahNumber((await params).n);
  if (!n) notFound();

  const [all, rank] = await Promise.all([getSurahTracks(n), getMyReciterRank()]);
  // Whole recordings stay ahead of excerpts (getSurahTracks' order); within
  // each, your reciters move to the front and the rest keep A–Z. A stable
  // sort on the rank alone does both.
  const ayat = SURAH_AYAH_COUNTS[n - 1] ?? 0;
  const whole = (t: (typeof all)[number]) => (t.ayahStart ?? 1) <= 1 && (t.ayahEnd == null || t.ayahEnd >= ayat);
  const tracks = [...all].sort(
    (a, b) =>
      Number(whole(b)) - Number(whole(a)) ||
      (rank.get(a.reciterId) ?? UNRANKED) - (rank.get(b.reciterId) ?? UNRANKED),
  );
  const reciters = new Set(tracks.map((t) => t.reciterName)).size;

  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/search" />
      <header className="mb-6 flex flex-col items-center gap-2 text-center">
        <p lang="ar" dir="rtl" aria-hidden className="font-arabic text-6xl leading-tight text-accent">
          {SURAH_NAMES_ARABIC[n - 1]}
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{SURAH_NAMES[n - 1]}</h1>
        <p className="text-sm text-muted tabular-nums">
          Surah {n} · {SURAH_AYAH_COUNTS[n - 1]} ayat
          {tracks.length > 0 && (
            <>
              {" "}
              · {reciters} {reciters === 1 ? "reciter" : "reciters"}
            </>
          )}
        </p>
      </header>

      {tracks.length > 0 ? (
        <>
          <div className="mb-4 flex justify-center gap-3">
            <SurahPlayButton tracks={tracks} />
            {tracks.length > 1 && <ShuffleButton tracks={tracks} />}
          </div>
          <SurahTrackList tracks={tracks} />
        </>
      ) : (
        <p className="py-10 text-center text-sm text-muted">No recitations yet</p>
      )}
    </div>
  );
}
