import { NextResponse } from "next/server";
import { getRecitersByIds, getTracksByIds } from "@/lib/queries";
import { MAX_RECENT_SEARCHES } from "@/lib/recent-searches";
import { MAX_LISTEN_HISTORY } from "@/lib/listen-history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Re-reads the recent-searches list the phone holds in localStorage, so an
 * edited title corrects itself and a deleted track drops out instead of
 * sitting there waiting to be tapped.
 *
 * Ids are capped at what the list can hold rather than trusted: the query
 * string is the client's, and an `IN` of arbitrary length is not.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const read = (key: string) =>
    (params.get(key) ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      // The larger of the two lists that hydrate through here — a tester's
      // listening history (components/tester-history.tsx) holds 20, and
      // capping at the search list's 10 dropped the rest as if deleted.
      .slice(0, Math.max(MAX_RECENT_SEARCHES, MAX_LISTEN_HISTORY));

  const [tracks, reciters] = await Promise.all([
    getTracksByIds(read("tracks")),
    getRecitersByIds(read("reciters")),
  ]);

  return NextResponse.json({ tracks, reciters });
}
