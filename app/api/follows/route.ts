import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const Body = z.object({ reciterId: z.string().min(1), follow: z.boolean() });

/**
 * Follow or unfollow a reciter, for the signed-in account only: a tester's
 * follows are theirs, the same as their hearts (app/api/favorites).
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { reciterId, follow } = parsed.data;
  const { accountId } = await requestAccount(req);

  if (follow) {
    const reciter = await prisma.reciter.findUnique({ where: { id: reciterId }, select: { id: true } });
    if (!reciter) return NextResponse.json({ error: "Reciter not found" }, { status: 404 });
    // Idempotent: following twice is a no-op.
    await prisma.reciterFollow.upsert({
      where: { accountId_reciterId: { accountId, reciterId } },
      create: { accountId, reciterId },
      update: {},
    });
  } else {
    await prisma.reciterFollow.deleteMany({ where: { accountId, reciterId } });
  }
  return NextResponse.json({ ok: true, follow });
}
