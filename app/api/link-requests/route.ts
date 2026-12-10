import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { myLinks, sendLink } from "@/lib/link-requests";
import { MAX_PASTE_LENGTH } from "@/lib/link-read";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * A tester's own links: the list their Add tab shows, and sending one more.
 *
 * Personal, so it is in TESTER_WRITES (proxy.ts): each call reads and writes
 * only the rows of whoever is signed in, never an account the request names.
 * Nothing here fetches the link (lib/link-requests.ts). Since Dec 10 2026 a
 * link sent with its reciter goes into the import queue as it is sent, for
 * the Mac at home to run; a hundred people pasting still cost the server a
 * row and a job each.
 */
export async function GET(req: Request) {
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ links: await myLinks(accountId) });
}

export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  if (accountId === "-") return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  // The day's five are counted in the database; this only stops a script.
  const limit = rateLimit(`links:${accountId}`, 20, 600);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await req.json().catch(() => null)) as
    | { text?: unknown; reciterId?: unknown; reciterName?: unknown }
    | null;
  const text = typeof body?.text === "string" ? body.text.slice(0, MAX_PASTE_LENGTH) : null;
  const result = await sendLink(accountId, text, { reciterId: body?.reciterId, reciterName: body?.reciterName });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ note: result.note, links: await myLinks(accountId) });
}
