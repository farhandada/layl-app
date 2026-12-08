import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/owner-only";
import { declineLink, openRequests, tellAdded } from "@/lib/link-requests";

export const runtime = "nodejs";

/**
 * The owner's Requests: links testers sent that nothing published answers
 * yet, and turning one down.
 *
 * Reading the list is also where anyone whose link the Mac's worker
 * published by itself is told (tellAdded): the worker has no notification
 * keys, and the owner opens this page after every import.
 */
export async function GET(req: Request) {
  const refused = await ownerOnly(req);
  if (refused) return refused;
  await tellAdded().catch((err) => console.error("link-requests: telling failed", err));
  return NextResponse.json({ requests: await openRequests() });
}

export async function POST(req: Request) {
  const refused = await ownerOnly(req);
  if (refused) return refused;
  const body = (await req.json().catch(() => null)) as { sourceUrl?: unknown; reason?: unknown } | null;
  if (typeof body?.sourceUrl !== "string" || !body.sourceUrl) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  await declineLink(body.sourceUrl, typeof body.reason === "string" ? body.reason : null);
  return NextResponse.json({ requests: await openRequests() });
}
