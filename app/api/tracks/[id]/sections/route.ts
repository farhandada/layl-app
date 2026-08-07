import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { transcribeWithTimestamps } from "@/lib/detect-audio";
import { findSections } from "@/lib/detect-boundaries";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string }> };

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
 * Offsets are against the original audio, matching the waveform and edit map.
 */
export async function GET(_req: Request, ctx: Ctx) {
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

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-sections-"));
  const filePath = path.join(dir, "audio.mp3");

  try {
    if (!(await downloadToFile(key, filePath))) {
      return NextResponse.json(
        { error: "The stored audio is missing." },
        { status: 404 },
      );
    }

    const transcript = await transcribeWithTimestamps(filePath);
    if (!transcript) {
      return NextResponse.json({ sections: [], surahNumber: track.surahNumber });
    }

    // Both thresholds are relaxed from the splitter's defaults, because the
    // thing being looked for here is small by nature. A Fatihah before the
    // surah holds only two windows of transcript — its ayat are short and
    // transcribe poorly — so the splitter's three-window floor discards it and
    // its sixty-second floor would fold it away even if it survived. Being
    // wrong here costs a suggestion chip the user ignores, not a bad cut.
    const sections = findSections(transcript, {
      minSectionSeconds: 10,
      minRunWindows: 2,
    }).map((s) => ({
      surahNumber: s.surahNumber,
      surahName: s.surahName,
      startSeconds: Number(s.startSeconds.toFixed(2)),
      endSeconds: s.endSeconds === null ? null : Number(s.endSeconds.toFixed(2)),
      confidence: s.confidence,
    }));

    return NextResponse.json({ sections, surahNumber: track.surahNumber });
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
