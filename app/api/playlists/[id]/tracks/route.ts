import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";

/**
 * The playlist, if it is the caller's. Someone else's answers like one that
 * doesn't exist, so a tester can't add to, reorder or empty the owner's.
 */
async function ownPlaylist(req: Request, playlistId: string) {
  const { accountId } = await requestAccount(req);
  return prisma.playlist.findFirst({ where: { id: playlistId, accountId }, select: { id: true } });
}

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const AddBody = z.object({ trackId: z.string().min(1) });

export async function POST(req: Request, ctx: Ctx) {
  const { id: playlistId } = await ctx.params;
  const parsed = AddBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "trackId is required" }, { status: 400 });
  }
  const { trackId } = parsed.data;

  const [playlist, track] = await Promise.all([
    ownPlaylist(req, playlistId),
    prisma.track.findUnique({ where: { id: trackId }, select: { id: true } }),
  ]);
  if (!playlist) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const last = await prisma.playlistTrack.findFirst({
    where: { playlistId },
    orderBy: { position: "desc" },
    select: { position: true },
  });

  // Upsert keeps "add" idempotent instead of blowing up on the composite key.
  await prisma.playlistTrack.upsert({
    where: { playlistId_trackId: { playlistId, trackId } },
    create: { playlistId, trackId, position: (last?.position ?? -1) + 1 },
    update: {},
  });

  return NextResponse.json({ ok: true });
}

const OrderBody = z.object({ trackIds: z.array(z.string().min(1)).max(5000) });

/**
 * Puts the playlist in the order given. The whole order is sent, not one
 * move, so a move that lands twice or out of turn still leaves the order the
 * screen last showed rather than one shifted twice.
 *
 * Tracks the page didn't send — drafts aren't listed on it — keep their
 * order between themselves and follow the ones that were.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id: playlistId } = await ctx.params;
  const parsed = OrderBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "trackIds is required" }, { status: 400 });
  }

  if (!(await ownPlaylist(req, playlistId))) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  const rows = await prisma.playlistTrack.findMany({
    where: { playlistId },
    orderBy: { position: "asc" },
    select: { trackId: true },
  });

  const inPlaylist = new Set(rows.map((r) => r.trackId));
  const sent = [...new Set(parsed.data.trackIds)].filter((id) => inPlaylist.has(id));
  const sentSet = new Set(sent);
  const order = [...sent, ...rows.map((r) => r.trackId).filter((id) => !sentSet.has(id))];

  await prisma.$transaction(
    order.map((trackId, position) =>
      prisma.playlistTrack.update({
        where: { playlistId_trackId: { playlistId, trackId } },
        data: { position },
      }),
    ),
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { id: playlistId } = await ctx.params;
  const trackId = new URL(req.url).searchParams.get("trackId");
  if (!trackId) {
    return NextResponse.json({ error: "trackId is required" }, { status: 400 });
  }

  if (!(await ownPlaylist(req, playlistId))) {
    return NextResponse.json({ error: "Playlist not found" }, { status: 404 });
  }
  await prisma.playlistTrack.deleteMany({ where: { playlistId, trackId } });
  return NextResponse.json({ ok: true });
}
