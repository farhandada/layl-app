import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const Body = z.object({ trackId: z.string().min(1), favorite: z.boolean() });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { trackId, favorite } = parsed.data;
  // Each account's own hearts: a tester's never show in the owner's library.
  const { accountId, role } = await requestAccount(req);

  if (favorite) {
    const track = await prisma.track.findUnique({
      where: { id: trackId },
      select: { id: true, publishedAt: true },
    });
    // A tester never sees a draft, so one hearted by id is a request for
    // something that, to them, doesn't exist.
    if (!track || (role !== "admin" && track.publishedAt === null)) {
      return NextResponse.json({ error: "Track not found" }, { status: 404 });
    }
    // Idempotent: re-favoriting an already-favorited track is a no-op.
    await prisma.favorite.upsert({
      where: { accountId_trackId: { accountId, trackId } },
      create: { accountId, trackId },
      update: {},
    });
  } else {
    await prisma.favorite.deleteMany({ where: { accountId, trackId } });
  }

  return NextResponse.json({ ok: true, favorite });
}
