import { prisma } from "@/lib/prisma";
import { hasNewsFor, isFeedbackKind, isFeedbackStatus, type FeedbackKind, type FeedbackStatus } from "@/lib/feedback";

/**
 * A tester's own notes and where each stands: Your feedback (the owner's
 * pick 6 of mockups/feedback-flow, Dec 15 2026; a note used to go in and
 * nothing came back). Own rows only, by account id; never anyone else's.
 */
export type MyNote = {
  id: string;
  kind: FeedbackKind | null;
  message: string;
  createdAt: string;
  status: FeedbackStatus | null;
  /** The owner has opened it: "Seen" before a status is set. */
  read: boolean;
  reply: string | null;
  /** Changed since they last looked: the dot on Home's pill and on the row. */
  news: boolean;
};

export async function myFeedback(accountId: string, limit = 50): Promise<MyNote[]> {
  const rows = await prisma.feedback.findMany({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    kind: isFeedbackKind(r.kind) ? r.kind : null,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
    status: isFeedbackStatus(r.status) ? r.status : null,
    read: r.readAt !== null,
    reply: r.reply,
    news: hasNewsFor({ changedAt: r.changedAt?.toISOString() ?? null, seenAt: r.seenAt?.toISOString() ?? null }),
  }));
}

/** Whether anything they sent has changed since they last looked: its own rows only. */
export async function hasFeedbackNews(accountId: string): Promise<boolean> {
  const rows = await prisma.feedback.findMany({
    where: { accountId, changedAt: { not: null } },
    select: { changedAt: true, seenAt: true },
  });
  return rows.some((r) => hasNewsFor({ changedAt: r.changedAt!.toISOString(), seenAt: r.seenAt?.toISOString() ?? null }));
}

/**
 * They opened Your feedback: everything changed so far is seen. Asked for
 * by the page once it is on screen, never written while it renders (a
 * prefetch would clear the dot unseen).
 */
export async function markFeedbackSeen(accountId: string, now = new Date()): Promise<number> {
  const res = await prisma.feedback.updateMany({
    where: { accountId, changedAt: { not: null } },
    data: { seenAt: now },
  });
  return res.count;
}
