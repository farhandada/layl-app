import { NextResponse } from "next/server";
import { searchReciters, searchTracks } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json({ tracks: [], reciters: [] });

  const [tracks, reciters] = await Promise.all([
    searchTracks(q),
    searchReciters(q),
  ]);

  return NextResponse.json({ tracks, reciters });
}
