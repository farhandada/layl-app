import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { getCircleBoard } from "@/lib/circles";

export const runtime = "nodejs";

/**
 * A circle's board as the page draws it, for the page to keep current while
 * it is open (components/circle-board.tsx, the owner Dec 12 2026: a friend
 * "knows he listened more but it doesn't show"). Members only, through
 * getCircleBoard, and a 404 to anyone else. `date` is the phone's today, as
 * the streak routes take it.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date" }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  const board = await getCircleBoard(accountId, id, date);
  if (!board) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(board, { headers: { "Cache-Control": "private, no-store" } });
}
