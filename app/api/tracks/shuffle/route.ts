import { NextResponse } from "next/server";
import { getShuffleTracks } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fetched on tap rather than rendered into the home page: the queue is the
 * whole library, which has no business being in the HTML of a page that mostly
 * gets scrolled past.
 */
export async function GET() {
  return NextResponse.json({ tracks: await getShuffleTracks() });
}
