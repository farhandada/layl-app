import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { RightsBody } from "@/lib/rights-form";

export const runtime = "nodejs";

/**
 * Takes an "Is this yours?" request (lib/rights-requests.ts).
 *
 * Public (proxy.ts) because the people it is for, a reciter or the channel
 * that posted a recording, have no Layl invite. So everything that can refuse
 * does so before the database is touched: size, then the caller's pace, then
 * a ceiling on the whole site's pace, then the body's shape. What gets past
 * is one insert. Neon wakes for that, which is the cost of the door; three a
 * caller an hour and forty a day across everyone keeps a crowd from turning
 * it into a way to keep the database awake.
 */
const PER_CALLER = 3;
const PER_CALLER_WINDOW_SECONDS = 3600;
const SITE_WIDE = 40;
const SITE_WIDE_WINDOW_SECONDS = 86_400;
const MAX_BODY_BYTES = 4096;

export async function POST(req: Request) {
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Too long" }, { status: 413 });

  for (const [key, limit, window] of [
    [`claim:${clientKey(req)}`, PER_CALLER, PER_CALLER_WINDOW_SECONDS],
    ["claim:*", SITE_WIDE, SITE_WIDE_WINDOW_SECONDS],
  ] as const) {
    const r = rateLimit(key, limit, window);
    if (!r.ok) {
      return NextResponse.json(
        { error: "Too many requests just now. Try again later." },
        { status: 429, headers: { "Retry-After": String(r.retryAfterSeconds) } },
      );
    }
  }

  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    /* refused below */
  }
  const parsed = RightsBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const b = parsed.data;
  await prisma.rightsRequest.create({
    data: { link: b.link, trackId: b.trackId ?? null, role: b.role, wants: b.wants, account: b.account, email: b.email },
    select: { id: true },
  });
  return NextResponse.json({ ok: true });
}
