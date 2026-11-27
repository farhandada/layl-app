"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import BackButton from "@/components/back-button";
import KahfSky from "@/components/kahf-sky";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";
import { KAHF, kahfIsDue } from "@/lib/home-shelves";
import { SURAH_AYAH_COUNTS, SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";
import { sunsetMinutes } from "@/lib/sunset";
import { clockIn, dateKeyIn } from "@/lib/time-zone";

/**
 * A surah page before its recitations arrive: the real header, since it is
 * drawn from the surah's number alone (in the address) and every name and
 * count is already on the phone. Only the play controls and the list wait.
 *
 * Until Nov 27 2026 this was a copy of the reciter page's placeholder — a
 * round photo the page doesn't have, and the list ~120px above where it
 * lands — so every surah opened by a jump. Laid out to the page's own
 * measurements (app/(app)/surah/[n]/page.tsx at 393px): back button at 4,
 * header from 56, Play and Shuffle at 227, rows of 61 from 291; on Al-Kahf
 * the resume pill at 251, "Reciters" at 339, rows from 375.
 */
export default function SurahLoading() {
  const pathname = usePathname();
  const n = Number(/^\/surah\/(\d+)/.exec(pathname)?.[1]);
  const known = Number.isInteger(n) && n >= 1 && n <= 114;
  const kahf = n === KAHF;
  const jumuah = useSyncExternalStore(noChange, () => kahf && isJumuahHere(), () => false);

  return (
    <div role="status" aria-label="Loading" className="relative mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      {kahf && <KahfSky />}
      <div className="relative">
        <BackButton fallback="/search" />
        {known ? (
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
            </p>
          </header>
        ) : (
          <header className="mb-6 flex flex-col items-center gap-2">
            <Skeleton className="h-[75px] w-24" />
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-5 w-44" />
          </header>
        )}
        {kahf ? (
          <>
            <Skeleton className="h-[60px] w-full rounded-full" />
            <h2 className="mt-7 mb-2 text-lg font-bold tracking-tight">Reciters</h2>
          </>
        ) : (
          <div className="mb-4 flex justify-center gap-3">
            <Skeleton className="h-12 w-[124px] rounded-full" />
            <Skeleton className="h-12 w-[107px] rounded-full" />
          </div>
        )}
        <SkeletonTrackRows count={8} />
      </div>
    </div>
  );
}

const noChange = () => () => {};

/**
 * Jumu'ah on this phone's own clock, as the page works it out from the `tz`
 * cookie (getIsJumuah in lib/queries.ts): the same pure functions, given the
 * zone the phone reports. Read once the page is on the phone; the server's
 * answer is "no", so a first load from the network adds the line after.
 */
function isJumuahHere(): boolean {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const read = clockIn(zone);
  const today = dateKeyIn(zone);
  if (!read || !today) return false;
  return kahfIsDue({ weekday: read.weekday, minutes: read.minutes, sunset: sunsetMinutes(zone, today) });
}
