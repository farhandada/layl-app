import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { CircleError } from "@/lib/circle-error";
import { changeJuz, JUZ_ACTIONS, type JuzAction } from "@/lib/circle-juz";

export const runtime = "nodejs";

/** Take a juz, give it back, mark it done or not, or start all 30 again. Members only. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => null)) as { action?: unknown; juz?: unknown } | null;
  const action = JUZ_ACTIONS.find((a) => a === body?.action) as JuzAction | undefined;
  if (!action) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  try {
    return NextResponse.json(await changeJuz(accountId, id, action, body?.juz));
  } catch (err) {
    if (err instanceof CircleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
