import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { overlaps } from "@/lib/duplicates";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({
  reciterId: z.string().trim().min(1),
  surah: z.coerce.number().int().min(1).max(114),
  from: z.coerce.number().int().min(1).max(286).optional(),
  to: z.coerce.number().int().min(1).max(286).optional(),
});

/**
 * What the library already holds of this passage by this reciter, for the Add
 * form to mention before the import is paid for. Advisory: it never blocks an
 * import, because two recordings of the same ayat are often exactly what was
 * wanted — a different night, a different maqam.
 */
export async function GET(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const parsed = Query.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return NextResponse.json({ tracks: [] });

  const { reciterId, surah, from, to } = parsed.data;
  const wanted = { ayahStart: from ?? null, ayahEnd: to ?? from ?? null };

  const existing = await prisma.track.findMany({
    where: { reciterId, surahNumber: surah },
    select: {
      id: true,
      title: true,
      ayahStart: true,
      ayahEnd: true,
      durationSeconds: true,
    },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({
    tracks: existing.filter((t) => overlaps(wanted, t)).slice(0, 3),
  });
}
