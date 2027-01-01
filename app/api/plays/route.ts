import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { addListening, getStreak } from "@/lib/listen-days";
import { requestAccount } from "@/lib/account";
import { accountToday } from "@/lib/day-zone-store";
import { openJuzOf } from "@/lib/circle-juz";
import { SURAH_AYAH_COUNTS } from "@/lib/surahs";
import { countsAsPlay, creditableSeconds } from "@/lib/listening-guard";

/**
 * How often listening position is reported to the server, mirrored from
 * REPORT_INTERVAL_MS in components/player-provider.tsx, plus slack for pause
 * and pagehide reports that fire between ticks. Caps how much of a single
 * report can land in the listening stats — applied here rather than as a zod
 * bound, so a stray large value degrades the stats instead of 400ing the
 * whole request and losing the resume position alongside it.
 */
const MAX_ELAPSED_SECONDS = 30;

export const runtime = "nodejs";

/**
 * Listening telemetry, for the home page recommendations.
 *
 *   start    a track began playing — counts towards "reciters you play most"
 *   progress where playback currently is, so it can be resumed later
 *   ended    finished, so there's nothing left to resume
 *   clip     time spent on a passage in Discover's swipe feed
 *
 * Deliberately fire-and-forget: a failure here must never disrupt playback, so
 * the client treats the response as optional. It reads one thing off it — the
 * `streakEarned` below — and a report that never lands simply doesn't
 * celebrate.
 */
const Body = z.object({
  trackId: z.string().min(1),
  event: z.enum(["start", "progress", "ended", "clip"]),
  positionSeconds: z.coerce.number().min(0).max(60 * 60 * 12).optional(),
  /**
   * The browser knows the real duration once metadata loads. Seeded tracks
   * arrive with 0 because the upstream API doesn't publish durations, so this
   * backfills them as you listen.
   */
  durationSeconds: z.coerce.number().min(1).max(60 * 60 * 12).optional(),
  /** The phone's date, for an account with no zone yet — see lib/local-date.ts. */
  localDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /**
   * Wall-clock seconds since the previous report, for the same stats.
   * Deliberately has no upper bound — MAX_ELAPSED_SECONDS clamps it below,
   * and rejecting a large value here would fail the whole request over a
   * field that only feeds a counter.
   */
  elapsedSeconds: z.coerce.number().min(0).finite().optional(),
  /**
   * The account the page was opened as. A page keeps reporting for a moment
   * after the session cookie changes under it — the dev switch, or a
   * tester's invite opened in a browser that's playing — and until Nov 2026
   * those reports were credited to whoever the cookie now named: a tester
   * was given two minutes of the owner's listening and the owner's resume
   * points. Optional, so a phone still running an older page isn't refused.
   */
  accountId: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackId, event, positionSeconds, durationSeconds, elapsedSeconds } =
    parsed.data;
  const { accountId } = await requestAccount(req);
  // Sent from a page opened as somebody else: nothing is written. 409 so it
  // reads as refused in a log; the page ignores the answer either way.
  if (parsed.data.accountId && parsed.data.accountId !== accountId) {
    return NextResponse.json({ error: "Reported for another account" }, { status: 409 });
  }

  const [track, localDate] = await Promise.all([
    prisma.track.findUnique({
      where: { id: trackId },
      select: { id: true, durationSeconds: true, reciterId: true, surahNumber: true },
    }),
    // The account's own day (lib/day-zone.ts), whatever date the page knew.
    accountToday(accountId, parsed.data.localDate),
  ]);
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  // Only fill in a missing duration — never overwrite a known one.
  const backfill =
    track.durationSeconds === 0 && durationSeconds
      ? { durationSeconds: Math.round(durationSeconds) }
      : {};

  /**
   * Logs the day's listening and reports back when *this* request is the one
   * that took it past the streak threshold, so the client can celebrate it
   * exactly once.
   *
   * The before-value is derived by subtracting what we just added rather than
   * read in a separate query: `increment` compiles to `SET x = x + n
   * RETURNING *`, so under concurrent reports from two devices each request
   * gets its own distinct after-value and only one of them can straddle the
   * threshold. A read-then-compare would let both see the same before-value
   * and both celebrate.
   */
  const bumpListenDay = async (): Promise<{ streakDays: number | null; won: boolean; todaySeconds: number } | null> => {
    // Older cached clients won't send this yet, and there's nothing to log
    // without a date to key it on.
    if (!localDate) return null;

    // Never more than has passed since this account's last report
    // (lib/listening-guard.ts), or a loop of reports was any number of hours.
    const seconds = elapsedSeconds
      ? Math.round(creditableSeconds(accountId, Math.min(elapsedSeconds, MAX_ELAPSED_SECONDS)))
      : 0;

    const [{ crossed, won, secondsListened }] = await Promise.all([
      addListening(accountId, localDate, seconds, event === "start"),
      // Per-reciter breakdown — drives the reciter profile's monthly total
      // and Home's most-listened list, each the listener's own. Skipped when
      // there's nothing to add, so a bare "start" doesn't create a zero row.
      seconds > 0
        ? prisma.reciterListenDay.upsert({
            where: {
              accountId_date_reciterId: { accountId, date: localDate, reciterId: track.reciterId },
            },
            create: {
              accountId,
              date: localDate,
              reciterId: track.reciterId,
              secondsListened: seconds,
            },
            update: { secondsListened: { increment: seconds } },
          })
        : null,
    ]);
    if (!crossed) return { streakDays: null, won, todaySeconds: secondsListened };

    // Only walked on the one report per day that meets the goal, so the
    // full read this does costs nothing on the common path.
    return { streakDays: (await getStreak(accountId, localDate)).streakDays, won, todaySeconds: secondsListened };
  };

  /**
   * The answer: the day's listening as the server now has it, which the
   * phone's streak line, ring and circle row count on from (the owner, Dec
   * 12 2026: "more live"; it was a stats read every 30s), and the streak
   * when this report met the goal.
   */
  const answer = (day: Awaited<ReturnType<typeof bumpListenDay>>, juz: number[] = []) =>
    NextResponse.json({
      ok: true,
      // A juz of this surah they have taken in a circle and not finished:
      // the phone keeps count of what is heard (lib/juz-heard.ts).
      ...(juz.length > 0 && track.surahNumber
        ? { juz: { surah: track.surahNumber, last: SURAH_AYAH_COUNTS[track.surahNumber - 1], juz } }
        : {}),
      ...(day ? { todaySeconds: day.todaySeconds, date: localDate } : {}),
      ...(day?.streakDays != null ? { streakEarned: { streakDays: day.streakDays, ...(day.won ? { wonBack: true } : {}) } } : {}),
    });

  // A clip in Discover's feed is listening, and counts toward the day's goal
  // and the reciter's minutes (the owner's pick, Nov 2026). It is not a play
  // of the recitation: thirty seconds from the middle of Al-Baqarah must not
  // leave it under "Pick up where you left off" at ayah 255, top Recently
  // played, or count toward On repeat. So nothing about the track is written.
  if (event === "clip") return answer(await bumpListenDay());

  const now = new Date();
  // Where this listener got to, with "ended" clearing it so a finished track
  // isn't offered for resuming. A "start" leaves a stored position alone: it
  // is the same report a resume makes.
  const position =
    event === "start"
      ? {}
      : { resumePositionSeconds: event === "ended" ? null : Math.round(positionSeconds ?? 0) };

  // Popularity is everyone's (the owner's pick, Nov 2026): every account's
  // "start" counts a play and moves Track.lastPlayedAt. Where each person got
  // to and what they played last are theirs, in TrackState.
  // Once per person per recitation in ten minutes (lib/listening-guard.ts):
  // a loop of starts raised what everyone sees as popular.
  const countedPlay = event === "start" && countsAsPlay(accountId, trackId);
  const [juz, , , , day] = await Promise.all([
    // On a start only: one indexed read a recitation, never one a report.
    event === "start" && track.surahNumber
      ? openJuzOf(accountId, track.surahNumber).catch((err) => {
          console.error("open juz:", err);
          return [];
        })
      : [],
    // This month's plays, for On repeat (TrackListenMonth). Only a counted
    // play, so a loop of starts can't put something on repeat; never a
    // clip (returned above). A failed write must not fail the report: the
    // listening and the resume point matter more than a ranking.
    countedPlay && localDate
      ? prisma.trackListenMonth
          .upsert({
            where: { accountId_month_trackId: { accountId, month: localDate.slice(0, 7), trackId } },
            create: { accountId, month: localDate.slice(0, 7), trackId, plays: 1 },
            update: { plays: { increment: 1 } },
            select: { plays: true },
          })
          .catch((err) => console.error("track listen month:", err))
      : null,
    prisma.track.update({
      where: { id: trackId },
      data: {
        ...(countedPlay ? { playCount: { increment: 1 } } : {}),
        lastPlayedAt: now,
        ...backfill,
      },
      // Nothing is read off it. Without a select Postgres sends the whole row
      // back, ayahTimings and all (9 KB on average, 81 KB on Al-Baqarah),
      // on every report four times a minute per listener; Neon's free plan
      // counts each byte (Dec 8 2026, test:accounts).
      select: { id: true },
    }),
    prisma.trackState.upsert({
      where: { accountId_trackId: { accountId, trackId } },
      create: {
        accountId,
        trackId,
        lastPlayedAt: now,
        playCount: event === "start" ? 1 : 0,
        // A first "start" writes 0, not nothing: null means heard to the
        // end, and the reciter page's Continue (lib/reciter-place.ts) must not
        // skip past one only tapped (Dec 12 2026).
        ...(event === "start" ? { resumePositionSeconds: 0 } : position),
      },
      update: {
        lastPlayedAt: now,
        ...(event === "start" ? { playCount: { increment: 1 } } : {}),
        ...position,
      },
    }),
    bumpListenDay(),
  ]);

  return answer(day, juz);
}
