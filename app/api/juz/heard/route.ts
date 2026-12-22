import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { addHeard } from "@/lib/circle-juz";

export const runtime = "nodejs";

const Body = z.object({
  /** Who the page was opened as, checked for the reason app/api/plays gives. */
  accountId: z.string().min(1),
  surah: z.number().int().min(1).max(114),
  heard: z.array(z.tuple([z.number().int().min(1), z.number().int().max(286)])).min(1).max(300),
});

/** Ayat the caller has just heard whole of a juz they have taken (lib/juz-heard.ts). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const { accountId } = await requestAccount(req);
  if (parsed.data.accountId !== accountId) {
    return NextResponse.json({ error: "Reported for another account" }, { status: 409 });
  }
  return NextResponse.json(await addHeard(accountId, parsed.data.surah, parsed.data.heard));
}
