import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { formatAvatar, parseAvatar } from "@/lib/account-identity";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const Body = z.object({ avatar: z.string().max(40).nullable() });

/**
 * Sets the signed-in account's own picture (Account → the picture). A
 * tester's as much as the owner's, so it is one of TESTER_WRITES in proxy.ts.
 *
 * `null` puts the default back. Anything else has to be a picture this build
 * can draw: it is read by the same `parseAvatar` the screen uses and stored
 * as that reads it back, so nothing reaches the column that would later fail
 * to parse and nothing the client made up is kept verbatim.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick a picture." }, { status: 400 });
  const avatar = parsed.data.avatar === null ? null : parseAvatar(parsed.data.avatar);
  if (parsed.data.avatar !== null && !avatar) {
    return NextResponse.json({ error: "That picture isn't one of the choices." }, { status: 400 });
  }
  const { accountId } = await requestAccount(req);
  const stored = avatar ? formatAvatar(avatar) : null;
  await prisma.account.update({ where: { id: accountId }, data: { avatar: stored } });
  return NextResponse.json({ ok: true, avatar: stored });
}
