import { NextResponse } from "next/server";
import { z } from "zod";
import { ownerOnly } from "@/lib/owner-only";
import { prisma } from "@/lib/prisma";
import { takeDown } from "@/lib/rights-requests";

export const runtime = "nodejs";

const Body = z.object({ id: z.string().min(1).max(40), action: z.enum(["takedown", "done"]) });

/** The owner's answer to an "Is this yours?" request (components/rights-requests.tsx). */
export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const { id, action } = parsed.data;
  if (action === "takedown") {
    const { count } = await takeDown(id);
    if (count === 0) return NextResponse.json({ error: "No recitation matches that link" }, { status: 404 });
    return NextResponse.json({ ok: true, count });
  }
  await prisma.rightsRequest.updateMany({ where: { id, doneAt: null }, data: { doneAt: new Date() } });
  return NextResponse.json({ ok: true });
}
