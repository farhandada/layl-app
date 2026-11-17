import { NextResponse } from "next/server";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { prisma } from "@/lib/prisma";
import { loadBySurah } from "@/lib/quran-corpus";
import { getRole } from "@/lib/session-role";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * What the Review screen needs to draw a recording: the stored ayah timeline
 * in **original** offsets, and how the track is labelled.
 *
 * Deliberately not `/ayat`, which maps everything through the edit for the
 * player and drops ayat inside a cut. Here the cuts are the subject, so the
 * timeline comes back as measured, beside the edit it will be compared with
 * (the client already holds `editMap`). No corpus text: the screen names
 * ayat by number. A track never aligned answers `timeline: null`, which the
 * screen shows as one piece to listen to and cut by hand.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const track = await prisma.track.findUnique({
    where: { id },
    select: {
      ayahTimings: true,
      surahNumber: true,
      surahName: true,
      ayahStart: true,
      ayahEnd: true,
      needsReview: true,
      detectionMethod: true,
      detectionConfidence: true,
      createdAt: true,
      publishedAt: true,
    },
  });
  // A draft's labels are the guesses not yet confirmed, and the review this
  // feeds is the owner's: a tester is told it isn't there.
  if (!track || (track.publishedAt === null && (await getRole()) !== "admin")) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const timeline = parseAyahTimeline(track.ayahTimings);
  const surah = timeline?.surahNumber ?? track.surahNumber;
  return NextResponse.json({
    // Not mapped *yet*: the worker marks an import done and then aligns it,
    // which takes minutes, so a Review opened from the "Added" row is usually
    // early rather than looking at a track that will never have a map.
    mappingSoon: !timeline && Date.now() - track.createdAt.getTime() < 30 * 60_000,
    // How many ayat the surah has, so "all 104 found" can be said honestly
    // without shipping the corpus to the phone.
    ayahCount: surah ? (loadBySurah().get(surah)?.length ?? null) : null,
    timeline: timeline
      ? {
          method: timeline.method,
          surahNumber: timeline.surahNumber,
          firstAyah: timeline.firstAyah,
          lastAyah: timeline.lastAyah,
          coverage: timeline.coverage,
          timings: timeline.timings,
        }
      : null,
    label: {
      surahNumber: track.surahNumber,
      surahName: track.surahName,
      ayahStart: track.ayahStart,
      ayahEnd: track.ayahEnd,
      needsReview: track.needsReview,
      detectionMethod: track.detectionMethod,
      detectionConfidence: track.detectionConfidence,
    },
  });
}
