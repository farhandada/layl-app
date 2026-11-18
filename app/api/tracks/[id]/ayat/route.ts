import { NextResponse } from "next/server";
import { getRole } from "@/lib/session-role";
import { isNoOp, keepRanges, parseEditMap, toEditedTime } from "@/lib/edit-map";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { prisma } from "@/lib/prisma";
import { ayahOwnText, basmalaText, loadBySurah } from "@/lib/quran-corpus";
import { translationOf } from "@/lib/translation";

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

  // The ayah's own words. The corpus runs the Basmala into ayah 1 of every
  // surah but Al-Fatihah and At-Tawbah, which is how the text is printed, not
  // a claim that it belongs to the ayah — and reading along, it shows up as a
  // first line that is half a formula and half the actual opening.
  // Ayah 0 is the Basmala, which every surah but At-Tawbah opens with and
  // which is not one of its numbered ayat. It is shown, on its own line and
  // without a number — the reciter says it, so someone reading along wants it
  // there.
  const opening = basmalaText(timeline.surahNumber);

  const byAyah = new Map(
    (loadBySurah().get(timeline.surahNumber) ?? []).map((a) => [
      a.ayah,
      ayahOwnText(timeline.surahNumber, a.ayah, a.text),
    ]),
  );

  const map = parseEditMap(track.editMap);
  const edited = isNoOp(map)
    ? null
    : keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);

  const ayat = timeline.timings
    .map((t) => {
      const text = t.ayah === 0 ? opening : byAyah.get(t.ayah);
      if (!text) return null;

      const start = edited ? toEditedTime(edited, t.startSeconds) : t.startSeconds;
      const end = edited ? toEditedTime(edited, t.endSeconds) : t.endSeconds;

      return {
        ayah: t.ayah,
        text,
        // Always sent: a surah's worth is a few KB (Al-Baqarah's ~60), and
        // having it lets the toggle in Follow along act at once.
        translation: translationOf(timeline.surahNumber, t.ayah),
        startSeconds: start,
        endSeconds: end,
        confidence: t.confidence,
      };
    })
    .filter((a) => a !== null)
    // An ayah inside a stretch the edit discards collapses to a zero-length
    // span here, because toEditedTime reports where playback resumes for
    // anything in a cut. It is never heard, so it is not in the timeline —
    // leaving it in would put a line in the view that the highlight can never
    // reach, and scroll past it.
    .filter((a) => a.endSeconds - a.startSeconds > 0.05);

  // Measured starts sit a beat late, never early: CTC marks a letter where
  // it peaks, not where it begins, so a tap on an ayah clipped its opening
  // "wa" or "ya". Measured against the sound's own onset on the owner's two
  // most-played clips (Nov 2026): 30-80 ms late where the dip between ayat
  // is clear, and the owner heard the clip from 40 ms. Served earlier rather
  // than stored earlier, so it reaches every aligned track at once without a
  // re-align. mp3quran's published timings are their own and left alone. The
  // larger misses (0.4-0.7s) want snapping to the onset at alignment time.
  if (timeline.method !== "published") leadStarts(ayat);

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
    ayat,
  });
}

/** How much earlier an aligner-made start is served. See its call site. */
const ONSET_LEAD_SECONDS = 0.12;

/**
 * Moves each start back by ONSET_LEAD_SECONDS, never behind the ayah before
 * it, and trims that ayah's end to meet it so no two ever overlap. In time
 * order, as the timeline is.
 */
function leadStarts(ayat: { startSeconds: number; endSeconds: number }[]) {
  for (let i = 0; i < ayat.length; i++) {
    const prev = ayat[i - 1];
    const floor = prev ? prev.startSeconds + 0.05 : 0;
    const start = Math.max(floor, ayat[i].startSeconds - ONSET_LEAD_SECONDS);
    if (start >= ayat[i].startSeconds) continue;
    ayat[i].startSeconds = start;
    if (prev && prev.endSeconds > start) prev.endSeconds = start;
  }
}

