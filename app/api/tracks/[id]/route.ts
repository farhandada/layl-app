import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { tellAdded } from "@/lib/link-requests";
import { pruneReciterIfOrphaned } from "@/lib/reciter-cleanup";
import { takenDown } from "@/lib/rights-requests";
import { deleteObject, storageKeyFor } from "@/lib/storage";
import { ayahRangeProblem, surahName } from "@/lib/surahs";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const PatchBody = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  reciterId: z.string().trim().min(1).optional(),
  surahNumber: z.number().int().min(1).max(114).nullable().optional(),
  ayahStart: z.number().int().min(1).max(286).nullable().optional(),
  ayahEnd: z.number().int().min(1).max(286).nullable().optional(),
});

/** Corrects metadata the title parser couldn't determine or got wrong. */
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const body = parsed.data;

  const existing = await prisma.track.findUnique({
    where: { id },
    select: {
      id: true,
      publishedAt: true,
      sourceUrl: true,
      reciterId: true,
      surahNumber: true,
      ayahStart: true,
      ayahEnd: true,
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  if (body.reciterId) {
    const reciter = await prisma.reciter.findUnique({
      where: { id: body.reciterId },
      select: { id: true },
    });
    if (!reciter) {
      return NextResponse.json({ error: "Reciter not found" }, { status: 400 });
    }
  }

  const data: Record<string, unknown> = {};
  if (body.title !== undefined) data.title = body.title;
  if (body.reciterId !== undefined) data.reciterId = body.reciterId;

  // surahName is always derived from the number, never accepted from the
  // client, so the two can't drift apart.
  if (body.surahNumber !== undefined) {
    data.surahNumber = body.surahNumber;
    data.surahName = body.surahNumber === null ? null : surahName(body.surahNumber);

    // Saving the edit dialog is the confirmation step, whether the value was
    // changed or merely accepted. Either way it's now human-verified, so it
    // leaves the review queue and stops being attributed to detection.
    data.detectionMethod = "manual";
    data.detectionConfidence = null;
    data.needsReview = false;

    // The same save publishes a draft. A queued import is held out of the
    // library until someone has looked at what detection guessed, and this
    // dialog is where they look — so confirming the surah and putting the
    // track in the library are one action rather than two.
    //
    // Only when it isn't published yet: an edit to a track that has been in
    // the library for months shouldn't move it to the top of "recently
    // added". This marks the first confirmation, not the latest edit.
    //
    // Never one taken down at its reciter's or channel's request ("Is this
    // yours?", lib/rights-requests.ts): fixing its details mustn't put it back.
    if (existing.publishedAt === null && !(await takenDown({ id, sourceUrl: existing.sourceUrl }))) data.publishedAt = new Date();
  }

  if (body.ayahStart !== undefined || body.ayahEnd !== undefined) {
    const { ayahStart, ayahEnd } = normalizeAyahRange(body.ayahStart, body.ayahEnd);
    data.ayahStart = ayahStart;
    data.ayahEnd = ayahEnd;
  }

  // Checked against what the row will hold, not only what was sent: changing
  // the surah alone can strand a range the new one is too short for.
  const problem = ayahRangeProblem(
    (data.surahNumber as number | null | undefined) === undefined
      ? existing.surahNumber
      : (data.surahNumber as number | null),
    "ayahStart" in data ? (data.ayahStart as number | null) : existing.ayahStart,
    "ayahEnd" in data ? (data.ayahEnd as number | null) : existing.ayahEnd,
  );
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const track = await prisma.track.update({ where: { id }, data });
  // Moving a reciter's last recitation to the right reciter leaves the wrong
  // one empty; only delete used to prune, so the bare profile stayed in the
  // Add form and Edit details pickers. Never fatal — see DELETE below.
  if (existing.reciterId !== track.reciterId) {
    await pruneReciterIfOrphaned(existing.reciterId).catch((err) => {
      console.error(`failed to prune reciter ${existing.reciterId}`, err);
    });
  }
  // A draft just went into the library: anyone who sent its link from their
  // Add tab is told (lib/link-requests.ts). Never fatal to the save.
  if (data.publishedAt) {
    await tellAdded().catch((err) => console.error("link-requests: telling failed", err));
  }
  return NextResponse.json({ ok: true, track });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const track = await prisma.track.findUnique({
    where: { id },
    select: {
      id: true,
      reciterId: true,
      audioUrl: true,
      originalAudioUrl: true,
      coverUrl: true,
    },
  });
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  // Remove the row first: an orphaned file is a smaller problem than a row
  // pointing at a file that's already gone.
  await prisma.track.delete({ where: { id } });

  // originalAudioUrl must be included, or undoing a trim leaves the untrimmed
  // copy behind on every delete.
  // The cover only if nothing else shows it: every piece of a split shares
  // the original's, so deleting one piece took the others' artwork with it.
  const coverStillUsed =
    track.coverUrl !== null &&
    (await prisma.track.count({ where: { coverUrl: track.coverUrl } })) > 0;
  for (const url of [
    track.audioUrl,
    track.originalAudioUrl,
    coverStillUsed ? null : track.coverUrl,
  ]) {
    const key = storageKeyFor(url);
    if (!key) continue;
    await deleteObject(key).catch((err) => {
      console.error(`failed to delete stored object ${key}`, err);
    });
  }

  // Reciters are created automatically on import, so one with nothing left
  // attached is an artefact — drop it rather than leave an empty profile.
  // After the files and never fatal: two quick deletes of a reciter's last two
  // recitations both found them orphaned, the second prune threw, and the
  // route answered 500 for a delete that had happened — before its files
  // were removed, so they were never removed at all.
  const removedReciter = await pruneReciterIfOrphaned(track.reciterId).catch((err) => {
    console.error(`failed to prune reciter ${track.reciterId}`, err);
    return null;
  });

  return NextResponse.json({ ok: true, removedReciter });
}
