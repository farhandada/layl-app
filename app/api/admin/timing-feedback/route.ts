import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Owner-only by its path: proxy.ts refuses /api/admin to anyone else. */
const VERDICTS = ["right", "early", "late", "wrong", "cut"] as const;

export async function GET(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const trackId = new URL(req.url).searchParams.get("track");
  if (!trackId) return NextResponse.json({ verdicts: {} });
  const rows = await prisma.timingFeedback.findMany({ where: { trackId }, select: { ayah: true, verdict: true } });
  return NextResponse.json({ verdicts: Object.fromEntries(rows.map((r) => [r.ayah, r.verdict])) });
}

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as {
    trackId?: string;
    ayah?: number;
    verdict?: string;
    startSeconds?: number;
    endSeconds?: number;
    method?: string;
  };
  if (
    !b.trackId ||
    !Number.isInteger(b.ayah) ||
    !(VERDICTS as readonly string[]).includes(b.verdict ?? "") ||
    typeof b.startSeconds !== "number" ||
    typeof b.endSeconds !== "number"
  ) {
    return NextResponse.json({ error: "Bad verdict" }, { status: 400 });
  }
  const data = {
    verdict: b.verdict!,
    startSeconds: b.startSeconds,
    endSeconds: b.endSeconds,
    method: b.method ?? "unknown",
  };
  await prisma.timingFeedback.upsert({
    where: { trackId_ayah: { trackId: b.trackId, ayah: b.ayah! } },
    create: { trackId: b.trackId, ayah: b.ayah!, ...data },
    update: data,
  });
  return NextResponse.json({ ok: true });
}
