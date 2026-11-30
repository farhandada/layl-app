import { NextResponse } from "next/server";
import { queueChangedAt } from "@/lib/import-queue-signal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * When the import queue last changed (lib/import-queue-signal.ts), for the
 * Mac's import agent to compare with what it last drained. Public in
 * proxy.ts, since the agent has no session: it says only a time, never what
 * is queued or by whom, and it reads no database, which is its whole point.
 */
export function GET() {
  return NextResponse.json({ changedAt: queueChangedAt() }, { headers: { "cache-control": "no-store" } });
}
