import { NextResponse } from "next/server";
import { tellAdded } from "@/lib/link-requests";
import { isWorker } from "@/lib/worker-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Mac's worker, having posted a tester's recitation (lib/tester-post.ts),
 * asks the site to tell whoever sent it: the server holds the notification
 * keys, the Mac doesn't. Public in proxy.ts, since the worker has no session,
 * and so it proves itself with the worker key (lib/worker-key.ts) before
 * anything touches the database: a stranger gets 401 and Neon sleeps on.
 *
 * At most one telling in WAIT_MS; a call inside the wait is not dropped but
 * runs once at its end, so two recitations posted 5s apart both get told.
 */
const WAIT_MS = 20_000;
let last = 0;
let pending: ReturnType<typeof setTimeout> | null = null;

function tell() {
  last = Date.now();
  void tellAdded().catch((err) => console.error("worker/published: telling failed", err));
}

export async function POST(req: Request) {
  if (!isWorker(req)) return new NextResponse(null, { status: 401 });
  const since = Date.now() - last;
  if (since >= WAIT_MS) tell();
  else if (!pending) {
    pending = setTimeout(() => {
      pending = null;
      tell();
    }, WAIT_MS - since);
  }
  return new NextResponse(null, { status: 204 });
}
