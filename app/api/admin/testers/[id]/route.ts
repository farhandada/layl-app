import { dropFilesOf } from "@/lib/link-requests";
import { ownerOnly } from "@/lib/owner-only";
import { testersLocked } from "@/lib/testers-lock";
import { NextResponse } from "next/server";
import { z } from "zod";
import { forgetTester } from "@/lib/account-access";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(1).max(40).optional(),
});

/**
 * Switches a tester on or off, or renames them. Off keeps everything — their
 * streak, hearts and playlists come back when they're switched on — and signs
 * them out everywhere: proxy.ts asks on every request, and its cached answer
 * is dropped here so that happens now rather than within the minute.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const locked = await testersLocked(req);
  if (locked) return locked;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { enabled, name } = parsed.data;
  const { count } = await prisma.account.updateMany({
    where: { id, role: "listener" },
    data: {
      ...(enabled === undefined ? {} : { disabledAt: enabled ? null : new Date() }),
      ...(name ? { name } : {}),
    },
  });
  forgetTester(id);
  if (!count) return NextResponse.json({ error: "Tester not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Removes a tester and, by cascade, everything of theirs. Asked first on the phone. */
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const locked = await testersLocked(req);
  if (locked) return locked;
  const { id } = await ctx.params;
  await dropFilesOf(id);
  // role: "listener" so a crafted request can never reach the owner's row.
  const { count } = await prisma.account.deleteMany({ where: { id, role: "listener" } });
  forgetTester(id);
  if (!count) return NextResponse.json({ error: "Tester not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
