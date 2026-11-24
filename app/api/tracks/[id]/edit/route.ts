import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { Prisma } from "@/app/generated/prisma/client";
import { renderEdit } from "@/lib/audio-edit";
import {
  editedDuration,
  isNoOp,
  normalizeSegments,
  parseEditMap,
  type EditMap,
} from "@/lib/edit-map";
import { probeDuration } from "@/lib/audio-trim";
import { prisma } from "@/lib/prisma";
import {
  deleteObject,
  downloadToFile,
  putObject,
  storageKeyFor,
} from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Segments are the current shape. The trim/cuts fields are still accepted so an
 * older client — or anything still posting the previous format — keeps working;
 * they're converted through the same reader that handles stored v1 records.
 */
const Body = z.object({
  segments: z
    .array(
      z.object({
        start: z.coerce.number().min(0),
        end: z.coerce.number().min(0),
        keep: z.boolean().default(true),
      }),
    )
    .max(200)
    .optional(),
  trimStart: z.coerce.number().min(0).nullable().default(null),
  trimEnd: z.coerce.number().min(0).nullable().default(null),
  cuts: z
    .array(z.object({ start: z.coerce.number().min(0), end: z.coerce.number().min(0) }))
    .max(50)
    .default([]),
});

type Ctx = { params: Promise<{ id: string }> };

/**
 * The untouched audio for a track, and whether it's currently doubling as the
 * playable file.
 *
 * Before the first edit there is only one file, so it's both. From then on the
 * original is kept aside and audioUrl is a render of the edit map against it.
 */
function sourceFor(track: { audioUrl: string; originalAudioUrl: string | null }) {
  return {
    url: track.originalAudioUrl ?? track.audioUrl,
    isFirstEdit: track.originalAudioUrl === null,
  };
}

/**
 * Applies an edit map, rendering from the original every time.
 *
 * Never renders from the current audio: doing so would compound edits, so
 * widening yesterday's cut would silently lose the audio between the old cut
 * and the new one, and each save would stack another generation of loss.
 */
export async function POST(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const track = await prisma.track.findUnique({ where: { id } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const source = sourceFor(track);
  const sourceKey = storageKeyFor(source.url);
  if (!sourceKey) {
    return NextResponse.json(
      {
        error:
          "This recitation streams from an external source, so there's nothing here to edit.",
      },
      { status: 400 },
    );
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-edit-"));
  const sourcePath = path.join(workDir, "source.mp3");
  const outputPath = path.join(workDir, "edited.mp3");

  try {
    if (!(await downloadToFile(sourceKey, sourcePath))) {
      return NextResponse.json(
        { error: "The stored audio is missing." },
        { status: 404 },
      );
    }

    const sourceDurationSeconds = await probeDuration(sourcePath);
    if (sourceDurationSeconds <= 0) {
      return NextResponse.json(
        { error: "Couldn't read the length of the stored audio." },
        { status: 400 },
      );
    }

    const map: EditMap = parsed.data.segments
      ? {
          version: 2,
          segments: normalizeSegments(parsed.data.segments, sourceDurationSeconds),
          sourceDurationSeconds,
        }
      : // Legacy shape: run it through the same reader as a stored v1 record so
        // there's only one place that knows how trim/cuts become segments.
        parseEditMap({
          version: 1,
          trimStart: parsed.data.trimStart,
          trimEnd: parsed.data.trimEnd,
          cuts: parsed.data.cuts,
          sourceDurationSeconds,
        });

    if (isNoOp(map)) {
      return NextResponse.json(
        { error: "Nothing to apply — no trim and no cuts." },
        { status: 400 },
      );
    }
    if (editedDuration(map, sourceDurationSeconds) <= 0) {
      return NextResponse.json(
        { error: "That would remove the whole recitation." },
        { status: 400 },
      );
    }

    const rendered = await renderEdit(
      sourcePath,
      outputPath,
      map,
      sourceDurationSeconds,
      workDir,
    );
    if (!rendered) {
      return NextResponse.json({ error: "Nothing left to keep." }, { status: 400 });
    }

    const audioUrl = await putObject(
      `audio/${randomUUID()}.mp3`,
      await fs.readFile(outputPath),
      "audio/mpeg",
    );

    // Superseded only once the row points at the new file. On the first edit
    // the old audioUrl becomes the original, so there's nothing to remove.
    const supersededKey = source.isFirstEdit
      ? null
      : storageKeyFor(track.audioUrl);

    const updated = await prisma.track.update({
      where: { id },
      data: {
        audioUrl,
        originalAudioUrl: source.url,
        editMap: map,
        durationSeconds: Math.round(await probeDuration(outputPath)),
        // Display only; the map is what actually decides. With segments, "how
        // much came off the front" is where the first kept stretch begins.
        trimOffsetSeconds: rendered.ranges[0]?.start || null,
      },
    });
    // Timings changed underneath everyone's place in it.
    await clearResumePoints(id);

    if (supersededKey) {
      await deleteObject(supersededKey).catch((err) => {
        console.error(`failed to delete superseded audio ${supersededKey}`, err);
      });
    }

    return NextResponse.json({ ok: true, track: updated, ranges: rendered.ranges });
  } catch (err) {
    console.error("edit failed", err);
    return NextResponse.json({ error: "Edit failed" }, { status: 500 });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Throws every edit away and puts the untouched original back. */
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const track = await prisma.track.findUnique({ where: { id } });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }
  if (!track.originalAudioUrl) {
    return NextResponse.json(
      { error: "This recitation hasn't been edited, so there's nothing to undo." },
      { status: 400 },
    );
  }

  const map = parseEditMap(track.editMap);
  const renderedKey = storageKeyFor(track.audioUrl);

  // The original's length was recorded when the edit was saved, so restoring it
  // doesn't mean pulling the whole file back out of storage to measure it.
  let durationSeconds = map.sourceDurationSeconds
    ? Math.round(map.sourceDurationSeconds)
    : 0;

  if (durationSeconds <= 0) {
    // Edited before that was recorded — fall back to measuring.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-reset-"));
    const filePath = path.join(dir, "audio.mp3");
    try {
      const key = storageKeyFor(track.originalAudioUrl);
      if (key && (await downloadToFile(key, filePath))) {
        durationSeconds = Math.round(await probeDuration(filePath));
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const updated = await prisma.track.update({
    where: { id },
    data: {
      audioUrl: track.originalAudioUrl,
      originalAudioUrl: null,
      // DbNull, not null: for a nullable Json column Prisma treats a bare null
      // as the JSON value `null` rather than clearing the field.
      editMap: Prisma.DbNull,
      trimOffsetSeconds: null,
      ...(durationSeconds > 0 ? { durationSeconds } : {}),
    },
  });
  await clearResumePoints(id);

  // Only after the row points back at the original.
  if (renderedKey) {
    await deleteObject(renderedKey).catch((err) => {
      console.error(`failed to delete edited audio ${renderedKey}`, err);
    });
  }

  return NextResponse.json({ ok: true, track: updated });
}

/** Every account's place in this recitation: an edit moves the audio under it. */
async function clearResumePoints(trackId: string) {
  await prisma.trackState.updateMany({
    where: { trackId },
    data: { resumePositionSeconds: null },
  });
}
