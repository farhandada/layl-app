import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const Body = z.object({ trackId: z.string().min(1), favorite: z.boolean() });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackId, favorite } = parsed.data;

  if (favorite) {
    // Idempotent: re-favoriting an already-favorited track is a no-op.
    await prisma.favorite.upsert({
      where: { trackId },
      create: { trackId },
      update: {},
    });
  } else {
    await prisma.favorite.deleteMany({ where: { trackId } });
  }

  return NextResponse.json({ ok: true, favorite });
}
