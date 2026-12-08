import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/owner-only";
import { addFile, declineLink, openRequests, tellAdded } from "@/lib/link-requests";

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
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;

  // A sent file, queued under the reciter the owner chose.
  if (typeof body?.fileId === "string") {
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const result = await addFile(body.fileId, { reciterId: text(body.reciterId), reciterName: text(body.reciterName) });
    if (!result.ok) return NextResponse.json({ error: result.error, requests: await openRequests() }, { status: result.status });
    return NextResponse.json({ requests: await openRequests() });
  }

  if (typeof body?.sourceUrl !== "string" || !body.sourceUrl) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const declined = await declineLink(body.sourceUrl, typeof body.reason === "string" ? body.reason : null);
  if (declined === null) {
    return NextResponse.json({ error: "It is being added right now. Try again in a minute." }, { status: 409 });
  }
  return NextResponse.json({ requests: await openRequests() });
}
