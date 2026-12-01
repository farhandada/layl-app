import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { FEEDBACK_KINDS } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_MESSAGE_LENGTH } from "@/lib/suggestions";

export const runtime = "nodejs";

const Body = z.object({
  // Optional: a page kept on a phone from before the sheet asked still sends
  // a note with none, and that note should arrive, not bounce.
  kind: z.enum(FEEDBACK_KINDS).optional(),
  message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
});

/**
 * A note from the signed-in account to the owner (Home's Feedback button, or
 * Account → Send feedback until Nov 23 2026), read under Settings → Feedback.
 *
 * Counted per account rather than per address: everyone here is signed in,
 * and two testers in one house share an address. Five in ten minutes is above
 * the pace anyone types at and below a stuck retry loop.
 */
export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    select: { name: true },
  });
  if (!account) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const limit = rateLimit(`feedback:${accountId}`, 5, 600);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  await prisma.feedback.create({
    data: {
      accountId,
      fromName: account.name,
      kind: parsed.data.kind ?? null,
      message: parsed.data.message,
    },
  });
  return NextResponse.json({ ok: true });
}
