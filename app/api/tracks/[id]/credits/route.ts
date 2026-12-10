import { NextResponse } from "next/server";
import { describeSource } from "@/lib/credits";
import { prisma } from "@/lib/prisma";
import { getRole } from "@/lib/session-role";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Credits for one recitation (components/credits-sheet.tsx): who recited it
 * and where it was first posted, with the link at the moment it starts.
 *
 * Asked when the sheet opens rather than carried on every track the player
 * holds: few people open Credits, and the source credit is a second table.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const track = await prisma.track.findUnique({
    where: { id },
    select: {
      title: true,
      sourceUrl: true,
      sourceStartSeconds: true,
      editMap: true,
      publishedAt: true,
      reciter: { select: { id: true, name: true, photoUrl: true } },
    },
  });
  // A tester gets nothing for a draft, as every other track route answers.
  if (!track || (track.publishedAt === null && (await getRole()) !== "admin")) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }
  const credit = track.sourceUrl
    ? await prisma.sourceCredit.findUnique({
        where: { sourceUrl: track.sourceUrl },
        select: { channel: true, postedAt: true, pageUrl: true, reachable: true },
      })
    : null;
  return NextResponse.json({
    title: track.title,
    reciter: track.reciter,
    source: describeSource(track, credit),
  });
}
