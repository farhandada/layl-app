import { NextResponse } from "next/server";
import { z } from "zod";
import {
  TESTERS_UNLOCK_COOKIE,
  TESTERS_UNLOCK_SECONDS,
  checkTestersCode,
  createTestersUnlock,
} from "@/lib/auth";
import { ownerOnly } from "@/lib/owner-only";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ code: z.string().min(1).max(100) });

/** Trades the Testers code for a 15-minute unlock cookie (lib/auth.ts). */
export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter the code" }, { status: 400 });

  // Every attempt counts, as on sign-in: limiting only wrong ones would let
  // a right guess through.
  if (!rateLimit(`testers-code:${clientKey(req)}`, 10, 600).ok) {
    return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  }
  // Fail closed and say why: a deploy that forgot the variable must not
  // open the screen, and "see the server log" is no answer on a phone.
  if (!process.env.TESTERS_CODE) {
    return NextResponse.json({ error: "TESTERS_CODE isn't set on the server" }, { status: 503 });
  }
  if (!checkTestersCode(parsed.data.code)) {
    return NextResponse.json({ error: "That code isn't right" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(TESTERS_UNLOCK_COOKIE, await createTestersUnlock(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TESTERS_UNLOCK_SECONDS,
  });
  return res;
}
