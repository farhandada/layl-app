import BackButton from "@/components/back-button";
import { notFound } from "next/navigation";
import SurahTrackList from "@/components/surah-track-list";
import ShuffleButton from "@/components/shuffle-button";
import SurahPlayButton from "@/components/surah-play-button";
import KahfPlay from "@/components/kahf-play";
import { KAHF } from "@/lib/home-shelves";
import { getIsJumuah, getMyReciterRank, getSurahTracks } from "@/lib/queries";
import { SURAH_AYAH_COUNTS, SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ n: string }>; searchParams: Promise<{ at?: string }> };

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
 *
 * **Al-Kahf's is its own** (look 1 of mockups/home/part-kahf-page, the
 * owner's pick, Nov 27 2026: "make Al-Kahf better than the others"): the
 * same page under Home's night sky, with Home's play pill — the Al-Kahf you
 * are partway through, in one tap — where Play and Shuffle are, and
 * "Jumu'ah" over the name while it is. It is where Home's Al-Kahf line
 * lands, and the one surah opened every week. The name stays the app's
 * green, not gold, at the owner's word.
 */
export default async function SurahPage({ params, searchParams }: Props) {
  const n = surahNumber((await params).n);
  if (!n) notFound();

  const kahf = n === KAHF;
  // `?at=fri-13` stands in for the clock in development, as on Home.
  const [all, rank, jumuah] = await Promise.all([
    getSurahTracks(n),
    getMyReciterRank(),
    kahf ? getIsJumuah((await searchParams).at) : false,
  ]);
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
    <div data-page className="page-push relative mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      {kahf && <KahfSky />}
      <div className="relative">
      <BackButton fallback="/search" />
      <header className="mb-6 flex flex-col items-center gap-2 text-center">
        {jumuah && (
          <p className="text-[10.5px] font-semibold tracking-[0.16em] text-accent uppercase">Jumu&apos;ah</p>
        )}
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
          {kahf ? (
            <>
              <KahfPlay tracks={tracks} />
              <h2 className="mt-7 mb-2 text-lg font-bold tracking-tight">Reciters</h2>
            </>
          ) : (
            <div className="mb-4 flex justify-center gap-3">
              <SurahPlayButton tracks={tracks} />
              {tracks.length > 1 && <ShuffleButton tracks={tracks} />}
            </div>
          )}
          <SurahTrackList tracks={tracks} />
        </>
      ) : (
        <p className="py-10 text-center text-sm text-muted">No recitations yet</p>
      )}
      </div>
    </div>
  );
}

/**
 * Home's night card as a sky behind the header: the same two blues, rising
 * out of the page's own colour at the top and fading back into it, so the
 * list under it is on the app's ground. It starts from the page's colour
 * because the status bar above is drawn in it: a sky that began blue ended
 * in a hard line under the clock (seen in the Simulator). A few faint stars,
 * kept off the Back button, the name and the pill, where one reads as a
 * stray dot.
 */
function KahfSky() {
  const stars: [number, number, number][] = [
    [120, 56, 0.8],
    [340, 40, 0.9],
    [60, 150, 0.6],
    [362, 160, 0.6],
    [318, 236, 0.5],
    [40, 228, 0.5],
  ];
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 h-[460px] bg-[linear-gradient(180deg,var(--color-bg)_0%,#0c1e33_24%,#0a1524_62%,var(--color-bg)_100%)]"
    >
      <svg viewBox="0 0 393 460" preserveAspectRatio="xMidYMin slice" className="h-full w-full">
        {stars.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff" opacity={0.3 + r * 0.3} />
        ))}
      </svg>
    </div>
  );
}
