import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findQuietStretches, probeDuration } from "@/lib/audio-trim";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * How long a quiet stretch has to be before it's worth flagging.
 *
 * Real sujud pauses in the Taraweeh recording here measure 2.8–5.3s, so the
 * original 6s missed every one of them. Three catches those while still
 * clearing the 1–2s breaths between ayat, and it's adjustable live anyway.
 */
const DEFAULT_MIN_SECONDS = 3;

/** A gap this close to either end is the trimmer's job, not a suggestion. */
const EDGE_TOLERANCE_SECONDS = 1;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Long silences in the middle of a recording, offered as things to cut.
 *
 * Internal only, deliberately. Identifying an intro as "this is Al-Fatihah"
 * would need speech recognition, so trimming the front stays a manual drag —
 * this endpoint never proposes anything at the edges.
 */
export async function GET(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const url = new URL(req.url);

  const minSeconds = Math.max(
    1,
    Number(url.searchParams.get("minSeconds")) || DEFAULT_MIN_SECONDS,
  );

  const track = await prisma.track.findUnique({
    where: { id },
    select: { audioUrl: true, originalAudioUrl: true },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  // The editor works against the original, so gaps have to be found there too
  // or the offsets wouldn't line up with the waveform.
  const key = storageKeyFor(track.originalAudioUrl ?? track.audioUrl);
  if (!key) {
    return NextResponse.json(
      { error: "This recitation streams from elsewhere." },
      { status: 400 },
    );
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-gaps-"));
  const filePath = path.join(dir, "audio.mp3");

  try {
    if (!(await downloadToFile(key, filePath))) {
      return NextResponse.json(
        { error: "The stored audio is missing." },
        { status: 404 },
      );
    }

    const durationSeconds = await probeDuration(filePath);
    const measured = await findQuietStretches(filePath, minSeconds);

    if (measured === null) {
      return NextResponse.json(
        { error: "Couldn't scan this recitation for gaps." },
        { status: 500 },
      );
    }

    const gaps = measured.silences
      .filter((s) => s.end !== null)
      .map((s) => ({ start: s.start, end: s.end as number }))
      // A gap running off either end is lead-in or run-out, which the trim
      // handles; only genuinely internal ones are suggestions.
      .filter(
        (s) =>
          s.start > EDGE_TOLERANCE_SECONDS &&
          s.end < durationSeconds - EDGE_TOLERANCE_SECONDS,
      )
      .map((s) => ({
        start: Number(s.start.toFixed(3)),
        end: Number(s.end.toFixed(3)),
      }));

    // noiseFloorDb is returned so a scan that finds nothing can be diagnosed
    // without adding logging and trying again.
    return NextResponse.json({
      gaps,
      minSeconds,
      durationSeconds,
      noiseFloorDb: measured.noiseFloorDb,
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
