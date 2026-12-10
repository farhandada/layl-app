import { NextResponse } from "next/server";
import { tellAdded } from "@/lib/link-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Mac's worker, having posted a tester's recitation (lib/tester-post.ts),
 * asks the site to tell whoever sent it: the server holds the notification
 * keys, the Mac doesn't. Public in proxy.ts, since the worker has no session.
 *
 * It takes nothing and says nothing: tellAdded only ever notifies someone
 * whose link a published recitation answers, so a stranger calling it can
 * at most make that happen sooner. What a call can cost is a database
 * wake-up, so it runs at most once in WAIT_MS however often it is asked.
 */
const WAIT_MS = 20_000;
let last = 0;

export async function POST() {
  const now = Date.now();
  if (now - last >= WAIT_MS) {
    last = now;
    await tellAdded().catch((err) => console.error("worker/published: telling failed", err));
  }
  return new NextResponse(null, { status: 204 });
}
