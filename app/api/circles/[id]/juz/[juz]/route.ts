import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { circleQuran } from "@/lib/circle-juz";
import { isJuz } from "@/lib/juz";
import { juzPlan } from "@/lib/juz-plan";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * What Listen plays for a juz the caller has taken, and how much of it is
 * left. Only for whoever has it: how far along someone is is theirs.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; juz: string }> }) {
  const { id, juz: raw } = await params;
  const juz = Number(raw);
  const { accountId } = await requestAccount(req);
  const member = await prisma.circleMember.findUnique({
    where: { circleId_accountId: { circleId: id, accountId } },
    select: { circleId: true },
  });
  const mine = member && isJuz(juz) && (await circleQuran(id))?.tiles[juz - 1].holder === accountId;
  if (!mine) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const plan = await juzPlan(accountId, juz, new URL(req.url).searchParams.get("reciter"));
  if (!plan) return NextResponse.json({ error: "Nothing to play" }, { status: 404 });
  return NextResponse.json(plan, { headers: { "Cache-Control": "private, no-store" } });
}
