import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/owner-only";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A line from the owner's own Discover panel, written to the server's log.
 *
 * The leave hitch (docs/decisions.md, "Changing tab into and out of
 * Discover") shows on the owner's iPhone and not on a quiet Mac, so its
 * evidence has to come from that phone. Asked for the panel paste, the
 * owner asked for it to be fetched instead ("u do it remotely", Dec 5
 * 2026): each `LEAVE` line is sent here as it is written, and read with
 * `docker logs deploy-app-1 | grep "\[diag\]"`.
 *
 * Owner only, here and in the sender (`components/nav.tsx`): a tester's
 * phone sends nothing, and nothing is stored in the DB. The line holds
 * frame timings and a tab address, no listening.
 */
export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const text = (await req.text()).slice(0, 2000).replace(/[\r\n]+/g, " ");
  console.log(`[diag] ${text}`);
  return new NextResponse(null, { status: 204 });
}
