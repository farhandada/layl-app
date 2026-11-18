import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { accountId } = await requestAccount(req);
  const playlists = await prisma.playlist.findMany({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    // Published only, the count Library and the playlist page give: this one
    // (the Add to playlist sheet) said 3 where they said 2.
    include: { _count: { select: { tracks: { where: { track: { publishedAt: { not: null } } } } } } },
  });

  return NextResponse.json({
    playlists: playlists.map((p) => ({
      id: p.id,
      name: p.name,
      trackCount: p._count.tracks,
    })),
  });
}

// Name is optional: creating a playlist shouldn't make you think of a name
// first. One is generated, and renaming happens in place afterwards.
const CreateBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
});

const DEFAULT_PREFIX = "My Playlist #";

/**
 * The next free "My Playlist #N".
 *
 * Numbered from the highest that exists rather than from the count, so
 * deleting #2 of three doesn't hand out a name already in use. Done here rather
 * than in the browser so two quick taps can't both decide they're #3.
 */
async function nextDefaultName(accountId: string): Promise<string> {
  const existing = await prisma.playlist.findMany({
    where: { accountId, name: { startsWith: DEFAULT_PREFIX } },
    select: { name: true },
  });

  let highest = 0;
  for (const { name } of existing) {
    const n = Number(name.slice(DEFAULT_PREFIX.length));
    if (Number.isInteger(n) && n > highest) highest = n;
  }

  return `${DEFAULT_PREFIX}${highest + 1}`;
}

export async function POST(req: Request) {
  const parsed = CreateBody.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid name" }, { status: 400 });
  }

  const { accountId } = await requestAccount(req);
  const playlist = await prisma.playlist.create({
    data: { accountId, name: parsed.data.name ?? (await nextDefaultName(accountId)) },
  });

  return NextResponse.json({
    playlist: { id: playlist.id, name: playlist.name, trackCount: 0 },
  });
}
