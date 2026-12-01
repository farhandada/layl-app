import { NextResponse } from "next/server";
import { getRole } from "@/lib/session-role";
import { followAlongOffered, parseAyahTimeline } from "@/lib/ayah-timeline";
import { prisma } from "@/lib/prisma";
import { timedAyat, timedBreaks, timedSleepStops } from "@/lib/track-ayat";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The follow-along timeline for a track: which ayah is recited when, and its
 * text.
 *
 * The join happens here rather than on the phone because the corpus is 1.3 MB
 * and a recitation needs a few dozen ayat of it. Sending the file to the client
 * would cost more than the audio does.
 *
 * Times come back already in **edited** time. Everything stored is in original
 * offsets — that's what lets an edit be re-derived rather than compounded — but
 * what the player has is `currentTime` on a render of those edits, and the
 * conversion needs the edit map, which the client would otherwise have to be
 * sent and taught to apply. One `toEditedTime` here is the whole of it.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;

  const track = await prisma.track.findUnique({
    where: { id },
    select: {
      ayahTimings: true,
      editMap: true,
      durationSeconds: true,
      surahName: true,
      surahNumber: true,
      publishedAt: true,
    },
  });
  // A tester gets nothing for a draft, the same answer /map gives.
  if (!track || (track.publishedAt === null && (await getRole()) !== "admin")) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const timeline = parseAyahTimeline(track.ayahTimings);
  // A timeline measured for one surah under a track since filed as another
  // (Edit details → "Wrong surah?") would draw the old surah's words and
  // highlights under the new name — a wrong label, which is worse than none.
  // Treated as not aligned until `pnpm ayat:align` measures it again.
  if (!timeline || timeline.surahNumber !== track.surahNumber) {
    // 404 rather than an error shape: "nobody has aligned this one" is the
    // ordinary state of most of the library, not a fault. The view asks, is
    // told no, and doesn't offer itself.
    return NextResponse.json(
      { error: "This recitation hasn't been aligned yet." },
      { status: 404 },
    );
  }

  const ayat = timedAyat(timeline, track);

  if (ayat.length === 0) {
    return NextResponse.json(
      { error: "The aligned ayat were all edited out of this track." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    surahNumber: timeline.surahNumber,
    surahName: track.surahName,
    coverage: timeline.coverage,
    // How these times were made — forced, published or whisper. Check
    // timings records it beside each verdict.
    method: timeline.method,
    // False where reading along with the recording showed the timeline
    // lighting the wrong ayah, or none, too much of the time
    // (lib/read-along.ts). The ayat are still sent: Skip breaks needs them to
    // know where not to jump, and Check timings is how the owner looks.
    followAlong: followAlongOffered(timeline),
    ayat,
    // What Skip breaks may jump: only what was measured and confirmed
    // (lib/break-check.ts). Empty for a timeline nobody has checked.
    breaks: timedBreaks(timeline, track, ayat),
    // Where the sleep timer may stop: measured quiet after a section's last
    // ayah (lib/sleep-stops.ts). Empty for a timeline nobody has measured.
    sleepStops: timedSleepStops(timeline, track),
  });
}
