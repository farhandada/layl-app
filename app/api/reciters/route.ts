import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getReciters } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ reciters: await getReciters() });
}

const CreateBody = z.object({
  name: z.string().trim().min(1).max(120),
  bio: z.string().trim().max(2000).optional().nullable(),
  photoUrl: z.string().trim().url().optional().nullable(),
});

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const parsed = CreateBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  const { name, bio, photoUrl } = parsed.data;

  // Names are unique — reuse the existing reciter instead of erroring.
  const reciter = await prisma.reciter.upsert({
    where: { name },
    create: { name, bio: bio ?? null, photoUrl: photoUrl ?? null },
    update: {},
  });

  return NextResponse.json({ reciter });
}
