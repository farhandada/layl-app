import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PLAYLIST_PREFIX, nextPlaylistName } from "@/lib/playlist-name";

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

// Name is optional here, though the app now always asks (the sheet in
// components/new-playlist-form.tsx, with the next default already typed in).
// A request without one still gets a generated name rather than a refusal.
const CreateBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
});

/**
 * The next free "My Playlist #N" for this account, for a request that named
 * none. Decided here rather than trusted from the browser, so two quick taps
 * can't both decide they're #3; the rule itself is lib/playlist-name.ts,
 * which the name sheet uses to show the same name before asking.
 */
async function nextDefaultName(accountId: string): Promise<string> {
  const existing = await prisma.playlist.findMany({
    where: { accountId, name: { startsWith: DEFAULT_PLAYLIST_PREFIX } },
    select: { name: true },
  });
  return nextPlaylistName(existing.map((p) => p.name));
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
