import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import {
  MAX_MESSAGE_LENGTH,
  SUGGESTION_CATEGORY_VALUES,
} from "@/lib/suggestions";

export const runtime = "nodejs";

/**
 * Takes a note for later — an idea, a bug, a recitation to find.
 *
 * Nothing reads these back in the app; `pnpm suggestions:export` does. That's
 * deliberate, and it's why this route is write-only: a triage screen is worth
 * building once there's a backlog to triage, not before.
 *
 * The length cap and the category list come from lib/suggestions.ts so the
 * sheet's textarea stops at the same place this does. The client bound is the
 * courtesy; this one is the rule, since the fetch can be made without the form.
 */

/**
 * Five notes per ten minutes, per caller.
 *
 * Loose on purpose. Behind the password gate the only person who can reach
 * this is whoever holds it, so this isn't defending against a crowd — it's
 * bounding what a stuck retry loop or a leaned-on submit button can write, the
 * same reason lib/rate-limit.ts exists for the upload routes. Jotting five
 * separate thoughts inside ten minutes and being told to wait would be the
 * limit misfiring, so it sits above the pace anyone actually types at.
 */
const RATE_LIMIT = 5;
const RATE_WINDOW_SECONDS = 600;

const Body = z.object({
  category: z.enum(SUGGESTION_CATEGORY_VALUES),
  message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  /**
   * Optional, and an empty string means "not given" rather than a validation
   * failure — an untouched input submits as "", and refusing that would fail
   * the whole note over the one field that was never required. Normalised to
   * null here so the column holds one shape for absent.
   */
  email: z
    .string()
    .trim()
    .max(200)
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, {
      message: "Invalid email",
    })
    .nullable()
    .optional(),
});

export async function POST(req: Request) {
  const limit = rateLimit(
    `suggest:${clientKey(req)}`,
    RATE_LIMIT,
    RATE_WINDOW_SECONDS,
  );
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many suggestions just now. Try again shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const { category, message, email } = parsed.data;

  const suggestion = await prisma.suggestion.create({
    data: { category, message, email: email ?? null },
    select: { id: true },
  });

  return NextResponse.json({ ok: true, id: suggestion.id });
}
