import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getListeningStats, STREAK_THRESHOLD_SECONDS } from "@/lib/queries";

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
 *
 * Deliberately fire-and-forget: a failure here must never disrupt playback, so
 * the client treats the response as optional. It reads one thing off it — the
 * `streakEarned` below — and a report that never lands simply doesn't
 * celebrate.
 */
const Body = z.object({
  trackId: z.string().min(1),
  event: z.enum(["start", "progress", "ended"]),
  positionSeconds: z.coerce.number().min(0).max(60 * 60 * 12).optional(),
  /**
   * The browser knows the real duration once metadata loads. Seeded tracks
   * arrive with 0 because the upstream API doesn't publish durations, so this
   * backfills them as you listen.
   */
  durationSeconds: z.coerce.number().min(1).max(60 * 60 * 12).optional(),
  /** The listener's own calendar date — see lib/local-date.ts. */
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
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackId, event, positionSeconds, durationSeconds, localDate, elapsedSeconds } =
    parsed.data;

  const track = await prisma.track.findUnique({
    where: { id: trackId },
    select: { id: true, durationSeconds: true, reciterId: true },
  });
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
  const bumpListenDay = async (): Promise<number | null> => {
    // Older cached clients won't send this yet, and there's nothing to log
    // without a date to key it on.
    if (!localDate) return null;

    const seconds = elapsedSeconds
      ? Math.round(Math.min(elapsedSeconds, MAX_ELAPSED_SECONDS))
      : 0;

    const [day] = await Promise.all([
      prisma.listenDay.upsert({
        where: { date: localDate },
        create: {
          date: localDate,
          playCount: event === "start" ? 1 : 0,
          secondsListened: seconds,
        },
        update: {
          ...(event === "start" ? { playCount: { increment: 1 } } : {}),
          ...(seconds > 0 ? { secondsListened: { increment: seconds } } : {}),
        },
      }),
      // Per-reciter breakdown of the same figure — drives the reciter
      // profile's monthly total and the home page's most-listened tier list.
      // Skipped when there's nothing to add so a bare "start" report (no
      // elapsed time yet) doesn't create a zero row for every reciter played.
      seconds > 0
        ? prisma.reciterListenDay.upsert({
            where: { date_reciterId: { date: localDate, reciterId: track.reciterId } },
            create: { date: localDate, reciterId: track.reciterId, secondsListened: seconds },
            update: { secondsListened: { increment: seconds } },
          })
        : null,
    ]);

    const before = day.secondsListened - seconds;
    const crossed =
      before < STREAK_THRESHOLD_SECONDS &&
      day.secondsListened >= STREAK_THRESHOLD_SECONDS;
    if (!crossed) return null;

    // Only walked on the one report per day that crosses, so the full-table
    // read this does costs nothing on the common path.
    const { streakDays } = await getListeningStats(localDate);
    return streakDays;
  };

  // "start" counts a play; the other two record where playback got to, with
  // "ended" clearing it so a finished track isn't offered for resuming.
  const progress =
    event === "start"
      ? { playCount: { increment: 1 } }
      : {
          resumePositionSeconds:
            event === "ended" ? null : Math.round(positionSeconds ?? 0),
        };

  const [, streakDays] = await Promise.all([
    prisma.track.update({
      where: { id: trackId },
      data: { ...progress, lastPlayedAt: new Date(), ...backfill },
    }),
    bumpListenDay(),
  ]);

  return NextResponse.json({
    ok: true,
    ...(streakDays !== null ? { streakEarned: { streakDays } } : {}),
  });
}
