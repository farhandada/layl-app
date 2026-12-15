import { NextResponse } from "next/server";
import { z } from "zod";
import { doneText, FEEDBACK_STATUSES, isFeedbackKind, MAX_REPLY_LENGTH } from "@/lib/feedback";
import { ownerOnly } from "@/lib/owner-only";
import { prisma } from "@/lib/prisma";
import { pushFeedbackDone } from "@/lib/push";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  /** The owner opened it. Sent by the tap, never by a page render or prefetch. */
  read: z.literal(true).optional(),
  /** Null clears it back to Seen. */
  status: z.enum(FEEDBACK_STATUSES).nullable().optional(),
  /** Empty clears it. */
  reply: z.string().trim().max(MAX_REPLY_LENGTH).optional(),
});

/**
 * The owner's hand on one note (Settings → Feedback; the owner's pick 7 of
 * mockups/feedback-flow, Dec 15 2026): opened, where it stands, a line back.
 * A status or reply that changes marks the note changed for the tester
 * (Your feedback, Home's dot); a note newly done tells them, once.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const note = await prisma.feedback.findUnique({ where: { id } });
  if (!note) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { read, status, reply } = parsed.data;
  const now = new Date();
  const nextStatus = status === undefined ? note.status : status;
  const nextReply = reply === undefined ? note.reply : reply || null;
  const changed = nextStatus !== note.status || nextReply !== note.reply;
  await prisma.feedback.update({
    where: { id },
    data: {
      ...(read && !note.readAt ? { readAt: now } : {}),
      // Setting a status or a reply is opening it too.
      ...(changed ? { status: nextStatus, reply: nextReply, changedAt: now, readAt: note.readAt ?? now } : {}),
    },
  });

  if (changed && nextStatus === "done" && note.status !== "done" && note.accountId) {
    const kind = isFeedbackKind(note.kind) ? note.kind : null;
    await pushFeedbackDone(note.accountId, doneText(kind, note.message)).catch((err) => {
      console.error(`feedback: telling ${note.accountId} failed`, err);
    });
  }
  return NextResponse.json({ ok: true });
}
