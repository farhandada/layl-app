import { NextResponse } from "next/server";
import { getTracksByAudioUrls } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** Library's Downloaded, for files saved before their details were kept. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const urls = url.searchParams.getAll("u").slice(0, 200);
  const tracks = await getTracksByAudioUrls(urls);
  return NextResponse.json({ tracks });
}
