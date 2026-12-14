import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { getCircleBoard } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";

export const runtime = "nodejs";

/**
 * A circle's board as the page draws it, for the page to keep current while
 * it is open (components/circle-board.tsx, the owner Dec 12 2026: a friend
 * "knows he listened more but it doesn't show"). Members only, through
 * getCircleBoard, and a 404 to anyone else, on the circles' own day
 * (lib/circle-day.ts); the `date` a phone still sends is not used.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await requestAccount(req);
  const board = await getCircleBoard(accountId, id, circleToday());
  if (!board) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(board, { headers: { "Cache-Control": "private, no-store" } });
}
