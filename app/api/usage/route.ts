import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { rateLimit } from "@/lib/rate-limit";
import { addUsage, flushUsageIfAwake } from "@/lib/usage-store";

export const runtime = "nodejs";

/**
 * A phone's batch of usage counts ({ "screen:home": 3, … }), sent as the app
 * goes to the background (lib/usage-client.ts). The account is read only to
 * know someone is signed in and to bound how often one phone sends; it is
 * not kept with the counts (lib/usage-store.ts). Asks nothing of the
 * database, so a batch never wakes it.
 */
export async function POST(req: Request) {
  const { role, accountId } = await requestAccount(req);
  if (accountId === "-") return new NextResponse(null, { status: 401 });
  // The owner's own taps are left out: they use Layl more than anyone and
  // would drown out what testers do.
  if (role === "admin") return new NextResponse(null, { status: 204 });
  if (!rateLimit(`usage:${accountId}`, 60, 3600).ok) return new NextResponse(null, { status: 429 });
  const text = await req.text().catch(() => "");
  if (text.length > 8_000) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return new NextResponse(null, { status: 400 });
  addUsage(body as Record<string, unknown>);
  flushUsageIfAwake();
  return new NextResponse(null, { status: 204 });
}
