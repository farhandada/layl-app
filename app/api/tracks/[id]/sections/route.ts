import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { probeDuration } from "@/lib/audio-trim";
import { transcribeWithTimestamps } from "@/lib/detect-audio";
import { findFatihahRecitations, findSections } from "@/lib/detect-boundaries";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

type Analysis = {
  sections: {
    surahNumber: number;
    surahName: string;
    startSeconds: number;
    endSeconds: number | null;
    confidence: number;
  }[];
  fatihahRanges: { startSeconds: number; endSeconds: number }[];
  durationSeconds: number;
};

/**
 * One transcription per recording, shared by everyone waiting on it.
 *
 * This exists because of a failure that looked nothing like its cause. Opening
 * the trim sheet starts a whole-file transcription — 30 seconds on a 27-minute
 * recording, which is the price of recognising the words and is fine. But the
 * sheet re-ran it on *every* open, and whisper runs pinned to the same cores
 * don't queue, they compete: measured on one recording, successive opens took
 * 57s, 61s, 117s and finally 6.0 minutes. The server answered 200 every time
 * and the browser had long since given up, so the symptom was a suggestion
 * chip that simply never appeared — silently, because the fetch failure was
 * swallowed.
 *
 * Keyed by storage key rather than track id: the analysis describes the
 * *original* audio, which an edit never rewrites, so it stays valid across
 * every edit and reset. Storing the in-flight promise rather than the result
 * is what makes two simultaneous openings share one run instead of racing.
 *
 * In-process and therefore lost on restart, which is the honest trade: the
 * alternative is a schema change to cache something that costs half a minute
 * to recompute, and the first open after a restart paying that is exactly what
 * it paid before.
 */
const analyses = new Map<string, Promise<Analysis>>();

function analyse(key: string, filePath: string): Promise<Analysis> {
  const running = analyses.get(key);
  if (running) return running;

  const started = (async (): Promise<Analysis> => {
    const durationSeconds = await probeDuration(filePath).catch(() => 0);
    const transcript = await transcribeWithTimestamps(filePath);
    if (!transcript) return { sections: [], fatihahRanges: [], durationSeconds };

    // Both thresholds are relaxed from the splitter's defaults, because the
    // thing being looked for here is small by nature. A Fatihah before the
    // surah holds only two windows of transcript — its ayat are short and
    // transcribe poorly — so the splitter's three-window floor discards it and
    // its sixty-second floor would fold it away even if it survived. Being
    // wrong here costs a row on a review sheet, not a bad cut: nothing this
    // route reports is applied without being shown and confirmed first.
    const found = findSections(transcript, {
      minSectionSeconds: 10,
      minRunWindows: 2,
    });

    return {
      durationSeconds,
      sections: found.map((s) => ({
        surahNumber: s.surahNumber,
        surahName: s.surahName,
        startSeconds: Number(s.startSeconds.toFixed(2)),
        endSeconds: s.endSeconds === null ? null : Number(s.endSeconds.toFixed(2)),
        confidence: s.confidence,
      })),
      // Read off the transcript rather than off `found`. A Fatihah is under a
      // minute, which is at the very limit of what section segmentation can
      // resolve: on the recording this was built against it surfaced three of
      // the six actually recited, and the other three were invisible to
      // anything downstream. See findFatihahRecitations.
      fatihahRanges: findFatihahRecitations(transcript).map((r) => ({
        startSeconds: Number(r.startSeconds.toFixed(2)),
        endSeconds: Number(r.endSeconds.toFixed(2)),
      })),
    };
  })();

  analyses.set(key, started);
  // A failure must not be what's cached, or one bad run poisons the recording
  // for the life of the process and reopening the sheet can never recover.
  started.catch(() => analyses.delete(key));
  return started;
}

/**
 * Which surah is being recited, and from when.
 *
 * This is what makes "trim off the bit that isn't the surah" possible. A
 * Taraweeh recording usually opens with Al-Fatihah before the surah it's filed
 * under, and no amount of silence detection can tell those apart — they're both
 * recitation. Identifying them needs to actually recognise the words, which the
 * splitter already does: whisper.cpp locally, matched against the vendored
 * corpus. Nothing here is new work, just a second use of it.
 *
 * `fatihahRanges` is deliberately the same idea, computed the same way, as the
 * field of that name on /api/admin/detect: every trusted occurrence rather
 * than the first, out past the aameen. The import form has been able to drop
 * all of them since it was built; the trim sheet — the only place to fix a
 * track already in the library — could only ever cut the lead-in, which on a
 * three-rakah recording leaves two Fatihahs in.
 *
 * Offsets are against the original audio, matching the waveform and edit map.
 */
export async function GET(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const track = await prisma.track.findUnique({
    where: { id },
    select: { audioUrl: true, originalAudioUrl: true, surahNumber: true },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const key = storageKeyFor(track.originalAudioUrl ?? track.audioUrl);
  if (!key) {
    return NextResponse.json(
      { error: "This recitation streams from elsewhere." },
      { status: 400 },
    );
  }

  // Answered before the download when it's already known, so a second open
  // costs nothing at all rather than a download plus a cache hit.
  const cached = analyses.get(key);
  if (cached) {
    return NextResponse.json({
      ...(await cached),
      surahNumber: track.surahNumber,
    });
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-sections-"));
  const filePath = path.join(dir, "audio.mp3");

  try {
    if (!(await downloadToFile(key, filePath))) {
      return NextResponse.json(
        { error: "The stored audio is missing." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      ...(await analyse(key, filePath)),
      surahNumber: track.surahNumber,
    });
  } catch (err) {
    console.error("section detection failed", err);
    return NextResponse.json(
      { error: "Couldn't work out where the surah starts." },
      { status: 500 },
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
