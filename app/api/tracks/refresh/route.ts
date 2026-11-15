import { NextResponse } from "next/server";
import { getTracksByIds } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IDS = 300;

/**
 * Re-reads specific tracks by id, for correcting a persisted player queue
 * against the database — see the restore effect in player-provider.tsx. A
 * title changed after a track was already queued and saved to localStorage
 * would otherwise sit there stale indefinitely, since the queue is only ever
 * read from storage, never re-fetched.
 *
 * Ids are capped rather than trusted: the query string is the client's, and
 * an `IN` of arbitrary length is not. The cap mirrors MAX_PERSISTED_QUEUE, the
 * most a queue can hold.
 */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, MAX_IDS);

  return NextResponse.json({ tracks: await getTracksByIds(ids) });
}
