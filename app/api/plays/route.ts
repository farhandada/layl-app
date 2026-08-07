import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * Listening telemetry, for the home page recommendations.
 *
 *   start    a track began playing — counts towards "reciters you play most"
 *   progress where playback currently is, so it can be resumed later
 *   ended    finished, so there's nothing left to resume
 *
 * Deliberately fire-and-forget: a failure here must never disrupt playback,
 * so the client ignores the response.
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
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackId, event, positionSeconds, durationSeconds } = parsed.data;

  const track = await prisma.track.findUnique({
    where: { id: trackId },
    select: { id: true, durationSeconds: true },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  // Only fill in a missing duration — never overwrite a known one.
  const backfill =
    track.durationSeconds === 0 && durationSeconds
      ? { durationSeconds: Math.round(durationSeconds) }
      : {};

  if (event === "start") {
    await prisma.track.update({
      where: { id: trackId },
      data: { playCount: { increment: 1 }, lastPlayedAt: new Date(), ...backfill },
    });
    return NextResponse.json({ ok: true });
  }

  if (event === "ended") {
    await prisma.track.update({
      where: { id: trackId },
      data: { resumePositionSeconds: null, lastPlayedAt: new Date(), ...backfill },
    });
    return NextResponse.json({ ok: true });
  }

  await prisma.track.update({
    where: { id: trackId },
    data: {
      resumePositionSeconds: Math.round(positionSeconds ?? 0),
      lastPlayedAt: new Date(),
      ...backfill,
    },
  });
  return NextResponse.json({ ok: true });
}
