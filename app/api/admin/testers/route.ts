import { ownerOnly } from "@/lib/owner-only";
import { testersLocked } from "@/lib/testers-lock";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createTester, listTesters } from "@/lib/testers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Settings → Testers. Under /api/admin, so proxy.ts refuses it to testers
 * without this route having to know who they are.
 */
export async function GET(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const locked = await testersLocked(req);
  if (locked) return locked;
  return NextResponse.json({ testers: await listTesters() });
}

const Body = z.object({ name: z.string().trim().min(1).max(40) });

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const locked = await testersLocked(req);
  if (locked) return locked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Name required" }, { status: 400 });
  }
  const tester = await createTester(parsed.data.name);
  return NextResponse.json({ ok: true, id: tester.id });
}
