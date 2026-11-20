import { NextResponse } from "next/server";
import { searchReciters, searchSurahs, searchTracks } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json({ tracks: [], reciters: [], surahs: [] });

  const [tracks, reciters, surahs] = await Promise.all([
    searchTracks(q),
    searchReciters(q),
    searchSurahs(q),
  ]);

  return NextResponse.json({ tracks, reciters, surahs });
}
