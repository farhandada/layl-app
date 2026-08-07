import { NextResponse } from "next/server";
import { z } from "zod";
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

  const playlist = await prisma.playlist
    .update({ where: { id }, data: { name: parsed.data.name } })
    .catch(() => null);

  if (!playlist) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, playlist });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  // PlaylistTrack rows cascade via the schema relation.
  const deleted = await prisma.playlist.deleteMany({ where: { id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
