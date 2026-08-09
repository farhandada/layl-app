import { NextResponse } from "next/server";
import { z } from "zod";
import { checkReciterDeletePassword } from "@/lib/auth";
import { stripHonorific } from "@/lib/honorifics";
import { prisma } from "@/lib/prisma";
import { deleteObject, storageKeyFor } from "@/lib/storage";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const PatchBody = z.object({
  /** Free text, not an enum — "Qari" and "Sheikh" are offered, not enforced. */
  honorific: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  bio: z.string().trim().max(2000).nullish(),
});

/**
 * Edits a reciter.
 *
 * The honorific is set by hand and never guessed: video metadata is exactly
 * what put titles into the name field in the first place, and getting this
 * wrong in the generous direction is worse than leaving the default.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;

  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const { honorific, bio } = parsed.data;
  // A title typed into the name box belongs in the honorific field, so it's
  // taken back out rather than stored — the same rule the backfill applied.
  const name = parsed.data.name ? stripHonorific(parsed.data.name) : undefined;

  if (name) {
    const clash = await prisma.reciter.findUnique({
      where: { name },
      select: { id: true },
    });
    if (clash && clash.id !== id) {
      return NextResponse.json(
        { error: `There's already a reciter called "${name}".` },
        { status: 409 },
      );
    }
  }

  try {
    const reciter = await prisma.reciter.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(honorific ? { honorific } : {}),
        ...(bio !== undefined ? { bio: bio ?? null } : {}),
      },
    });
    return NextResponse.json({ ok: true, reciter });
  } catch {
    return NextResponse.json({ error: "Reciter not found" }, { status: 404 });
  }
}

const DeleteBody = z.object({ password: z.string().min(1) });

/**
 * Deletes a reciter and every recitation attributed to them.
 *
 * Deliberately not the same thing as `pruneReciterIfOrphaned`. That one fires
 * as a side effect of removing someone's last track and spares a profile with
 * an uploaded photo, on the grounds that a curated photo is the one part worth
 * keeping when the profile empties by accident. Here the profile *is* the
 * target, so that exception doesn't apply — sparing it would leave behind
 * exactly what was asked to be removed.
 *
 * Guarded by its own password because it's irreversible and takes an unbounded
 * amount with it: this is the difference between deleting one recitation and
 * deleting a hundred and fourteen.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;

  const parsed = DeleteBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Password required" }, { status: 400 });
  }
  if (!checkReciterDeletePassword(parsed.data.password)) {
    // No detail about what was wrong, and the same shape as any other failure.
    return NextResponse.json({ error: "That password isn't right." }, { status: 403 });
  }

  const reciter = await prisma.reciter.findUnique({
    where: { id },
    select: {
      name: true,
      photoUrl: true,
      tracks: {
        select: { id: true, audioUrl: true, originalAudioUrl: true, coverUrl: true },
      },
    },
  });
  if (!reciter) {
    return NextResponse.json({ error: "Reciter not found" }, { status: 404 });
  }

  // Gathered before anything is deleted. The tracks go with the reciter via
  // `onDelete: Cascade`, and once those rows are gone nothing records which
  // files were theirs — they'd sit on disk forever with no way to find them.
  // originalAudioUrl matters as much as audioUrl: a trimmed track keeps the
  // untouched download too, and missing it leaves the larger of the two.
  const keys = [
    ...reciter.tracks.flatMap((t) => [t.audioUrl, t.originalAudioUrl, t.coverUrl]),
    reciter.photoUrl,
  ]
    .map(storageKeyFor)
    .filter((key): key is string => key !== null);

  const trackIds = reciter.tracks.map((t) => t.id);

  // Rows first: an orphaned file is a smaller problem than a row pointing at a
  // file that's already gone, which is a broken player rather than wasted disk.
  await prisma.reciter.delete({ where: { id } });

  for (const key of keys) {
    await deleteObject(key).catch((err) => {
      console.error(`failed to delete stored object ${key}`, err);
    });
  }

  return NextResponse.json({
    ok: true,
    name: reciter.name,
    trackIds,
    trackCount: trackIds.length,
  });
}
