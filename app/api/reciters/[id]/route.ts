import { NextResponse } from "next/server";
import { z } from "zod";
import { stripHonorific } from "@/lib/honorifics";
import { prisma } from "@/lib/prisma";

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
