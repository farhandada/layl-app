import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { Track } from "@/app/generated/prisma/client";
import {
  MIN_SEGMENT_SECONDS,
  planSegments,
  sliceSegments,
  snapCuts,
} from "@/lib/audio-split";
import { probeDuration } from "@/lib/audio-trim";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import {
  deleteObject,
  downloadToFile,
  putObject,
  storageKeyFor,
} from "@/lib/storage";
import { surahName } from "@/lib/surahs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Slicing is fast, but the audio has to come back out of storage first.
export const maxDuration = 300;

const Segment = z.object({
  /** Offset within *this* track. The first segment must start at 0. */
  startSeconds: z.coerce.number().min(0),
  title: z.string().trim().min(1).max(300),
  surahNumber: z.coerce.number().int().min(1).max(114).nullish(),
  ayahStart: z.coerce.number().int().min(1).max(286).nullish(),
  ayahEnd: z.coerce.number().int().min(1).max(286).nullish(),
});

const Body = z.object({
  // Fewer than two isn't a split, and twenty is far past anything real.
  segments: z.array(Segment).min(2).max(20),
  /** Nudge each cut onto the nearest pause. */
  snapToSilence: z.boolean().default(true),
});

type Ctx = { params: Promise<{ id: string }> };

/**
 * Cuts one recitation into several tracks.
 *
 * A single upload often runs through more than one surah; this turns it into a
 * track per surah, each labelled and playable on its own. The original row and
 * its audio are replaced by the pieces — re-importing the source URL brings the
 * whole recording back.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }
  const body = parsed.data;

  if (body.segments[0].startSeconds !== 0) {
    return NextResponse.json(
      { error: "The first segment has to start at the beginning." },
      { status: 400 },
    );
  }

  const track = await prisma.track.findUnique({ where: { id } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const sourceKey = storageKeyFor(track.audioUrl);
  if (!sourceKey) {
    return NextResponse.json(
      {
        error:
          "This recitation streams from an external source, so there's no file here to cut.",
      },
      { status: 400 },
    );
  }

  // Playlist membership and the favourite flag are read now and rebuilt onto
  // the first piece: deleting the original cascades them away, and losing a
  // playlist entry silently because you tidied up a track would be miserable.
  const [memberships, favourite] = await Promise.all([
    prisma.playlistTrack.findMany({ where: { trackId: id } }),
    prisma.favorite.findUnique({ where: { trackId: id } }),
  ]);

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-split-"));
  const sourcePath = path.join(workDir, "source.mp3");

  try {
    if (!(await downloadToFile(sourceKey, sourcePath))) {
      return NextResponse.json(
        { error: "The stored audio for this recitation is missing." },
        { status: 404 },
      );
    }

    const durationSeconds = await probeDuration(sourcePath);
    if (durationSeconds <= 0) {
      return NextResponse.json(
        { error: "Couldn't read the length of the stored audio." },
        { status: 400 },
      );
    }

    const requestedCuts = body.segments.slice(1).map((s) => s.startSeconds);
    const snapped = body.snapToSilence
      ? await snapCuts(sourcePath, requestedCuts)
      : requestedCuts.map((atSeconds) => ({ atSeconds, snapped: false }));

    const plan = planSegments(
      snapped.map((s) => s.atSeconds),
      durationSeconds,
    );

    // planSegments drops cuts that are out of range or too close together. If
    // it dropped any, the pieces no longer line up with the labels the caller
    // sent, so refuse rather than attach a surah name to the wrong audio.
    if (plan.length !== body.segments.length) {
      return NextResponse.json(
        {
          error:
            `Some cut points are unusable — each piece has to be at least ` +
            `${MIN_SEGMENT_SECONDS}s long and inside the recording.`,
        },
        { status: 400 },
      );
    }

    const sliced = await sliceSegments(sourcePath, plan, workDir);

    // Uploads happen before the transaction: they're the slow part, and a
    // stray object costs nothing while a timed-out transaction costs the split.
    const uploaded = await Promise.all(
      sliced.map(async (segment) => ({
        segment,
        audioUrl: await putObject(
          `audio/${randomUUID()}.mp3`,
          await fs.readFile(segment.filePath),
          "audio/mpeg",
        ),
      })),
    );

    const created = await prisma.$transaction(async (tx) => {
      // The original goes first: it holds (sourceUrl, sourceStartSeconds = 0),
      // which is exactly what the first piece is about to claim.
      await tx.track.delete({ where: { id } });

      const rows: Track[] = [];
      for (const [i, { segment, audioUrl }] of uploaded.entries()) {
        const meta = body.segments[i];
        const { ayahStart, ayahEnd } = normalizeAyahRange(
          meta.ayahStart,
          meta.ayahEnd,
        );

        rows.push(
          await tx.track.create({
            data: {
              reciterId: track.reciterId,
              title: meta.title,
              surahNumber: meta.surahNumber ?? null,
              surahName: meta.surahNumber ? surahName(meta.surahNumber) : null,
              ayahStart,
              ayahEnd,
              audioUrl,
              coverUrl: track.coverUrl,
              durationSeconds: segment.durationSeconds,
              sourceUrl: track.sourceUrl,
              // Offsets are absolute within the original source, so splitting
              // a piece again still describes where it came from.
              sourceStartSeconds:
                track.sourceStartSeconds + segment.startSeconds,
              sourceEndSeconds:
                segment.endSeconds === null
                  ? track.sourceEndSeconds
                  : track.sourceStartSeconds + segment.endSeconds,
              // Published if what was split was. Left out until Nov 2026, so
              // every piece of a split landed as a draft and the recitation
              // vanished from Home, Search and its reciter's page into
              // "Waiting for you" — Gebril's Al-Qasas and Al-Alaq in production.
              publishedAt: track.publishedAt,
              // The cuts and labels were chosen by hand.
              detectionMethod: "manual",
              // An unlabelled piece belongs in the tagging queue, same as any
              // other import we couldn't identify.
              needsReview: meta.surahNumber == null,
            },
          }),
        );
      }

      if (memberships.length > 0) {
        await tx.playlistTrack.createMany({
          data: memberships.map((m) => ({
            playlistId: m.playlistId,
            trackId: rows[0].id,
            position: m.position,
            addedAt: m.addedAt,
          })),
        });
      }
      if (favourite) {
        await tx.favorite.create({
          data: { trackId: rows[0].id, createdAt: favourite.createdAt },
        });
      }

      return rows;
    });

    // Only once the pieces are safely in the database. A failure here leaves a
    // stray file; doing it earlier would leave tracks with no audio.
    for (const url of [track.audioUrl, track.originalAudioUrl]) {
      const key = storageKeyFor(url);
      if (!key) continue;
      await deleteObject(key).catch((err) => {
        console.error(`failed to delete split source audio ${key}`, err);
      });
    }

    return NextResponse.json({
      ok: true,
      tracks: created,
      // So the UI can say a cut was moved onto a pause rather than silently
      // landing somewhere the user didn't click.
      cuts: snapped,
    });
  } catch (err) {
    console.error("split failed", err);
    return NextResponse.json({ error: "Split failed" }, { status: 500 });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
