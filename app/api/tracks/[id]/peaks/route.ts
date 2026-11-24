import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_BUCKETS, computePeaks } from "@/lib/audio-peaks";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Decoding a long recitation takes a few seconds.
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Waveform data for the audio editor.
 *
 * `source=original` reads the untouched download rather than what's playing,
 * which is what the editor draws on: every edit is re-derived from the original,
 * so the handles have to be positioned against it.
 */
export async function GET(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const url = new URL(req.url);

  const track = await prisma.track.findUnique({
    where: { id },
    select: { audioUrl: true, originalAudioUrl: true },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const wantOriginal = url.searchParams.get("source") === "original";
  const sourceUrl =
    wantOriginal && track.originalAudioUrl
      ? track.originalAudioUrl
      : track.audioUrl;

  const key = storageKeyFor(sourceUrl);
  if (!key) {
    return NextResponse.json(
      { error: "This recitation streams from elsewhere, so it can't be edited." },
      { status: 400 },
    );
  }

  const buckets = Number(url.searchParams.get("buckets")) || DEFAULT_BUCKETS;

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-peaks-"));
  const filePath = path.join(dir, "audio.mp3");

  try {
    if (!(await downloadToFile(key, filePath))) {
      return NextResponse.json(
        { error: "The stored audio is missing." },
        { status: 404 },
      );
    }

    const result = await computePeaks(filePath, buckets);
    if (!result) {
      return NextResponse.json(
        { error: "Couldn't read the waveform for this recitation." },
        { status: 500 },
      );
    }

    return NextResponse.json(result);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
