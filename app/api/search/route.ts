import { NextResponse } from "next/server";
import { searchReciters, searchSurahs, searchTracks, searchVerse } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json({ tracks: [], reciters: [], surahs: [], verse: null });

  const [tracks, reciters, surahs, verse] = await Promise.all([
    searchTracks(q),
    searchReciters(q),
    searchSurahs(q),
    searchVerse(q),
  ]);

  return NextResponse.json({ tracks, reciters, surahs, verse });
}
