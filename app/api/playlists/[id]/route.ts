import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const PatchBody = z.object({ name: z.string().trim().min(1).max(100) });

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  // Someone else's playlist is one that doesn't exist, as far as this says.
  const { accountId } = await requestAccount(req);
  const { count } = await prisma.playlist.updateMany({
    where: { id, accountId },
    data: { name: parsed.data.name },
  });
  const playlist = count ? await prisma.playlist.findFirst({ where: { id, accountId } }) : null;

  if (!playlist) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, playlist });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const { accountId } = await requestAccount(req);
  // PlaylistTrack rows cascade via the schema relation.
  const deleted = await prisma.playlist.deleteMany({ where: { id, accountId } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
