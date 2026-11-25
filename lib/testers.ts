/**
 * Testers as the owner manages them (Settings → Testers) and as sign-in finds
 * them. Server-only: it reads the database.
 */
import { isFeedbackKind, type FeedbackKind } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { newInviteCode, normalizeInviteCode } from "@/lib/invite-code";

/** A switched-on tester whose invite code this is, however it was typed. */
export async function findTesterByCode(typed: string) {
  const code = normalizeInviteCode(typed);
  if (!code) return null;
  return prisma.account.findFirst({
    where: { inviteCode: code, role: "listener", disabledAt: null },
    select: { id: true, name: true },
  });
}

/**
 * The switched-on tester an invite link names, and whether the link has been
 * used. A link works once (app/join/[code]); the code goes on working when
 * typed (`findTesterByCode`). The owner's ask, Nov 22 2026: an invite sent
 * into a group chat let everyone in it sign in as that one tester.
 */
export async function findTesterForLink(code: string) {
  return prisma.account.findFirst({
    where: { inviteCode: code, role: "listener", disabledAt: null },
    select: { id: true, name: true, inviteLinkUsedAt: true },
  });
}

/**
 * Spends a tester's link, once. True for the one request that did; false
 * when it was already spent, however close together two taps arrive — the
 * condition is in the write, not read beforehand.
 */
export async function spendInviteLink(accountId: string): Promise<boolean> {
  const { count } = await prisma.account.updateMany({
    where: { id: accountId, role: "listener", disabledAt: null, inviteLinkUsedAt: null },
    data: { inviteLinkUsedAt: new Date() },
  });
  return count === 1;
}

/**
 * A new tester and their code. The code is unique by index; a collision at
 * 31^8 is not going to happen, but the retry costs nothing and means a
 * database error is never what the owner sees for it.
 */
export async function createTester(name: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.account.create({
        data: { name, role: "listener", inviteCode: newInviteCode() },
      });
    } catch (err) {
      if (attempt >= 3) throw err;
    }
  }
}

export type TesterRow = {
  id: string;
  name: string;
  inviteCode: string;
  enabled: boolean;
  /** When their link was used to join: it works once (app/join/[code]). */
  linkUsedAt: string | null;
  createdAt: string;
};

/**
 * Every tester, newest first, as the Testers screen draws them. Nothing about
 * when they last opened the app (the owner, Nov 24 2026: "I just want to see
 * their name"), and nothing about their listening: until Nov 23 2026 each row carried "N of 14 days · M min",
 * and the owner then asked that no one's listening be shown as theirs; on
 * Nov 25 2026, that they see none of it at all (CLAUDE.md, "The owner reads
 * no one's listening").
 * `pnpm test:listening-private` holds this.
 */
export async function listTesters(): Promise<TesterRow[]> {
  const rows = await prisma.account.findMany({
    where: { role: "listener" },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    inviteCode: r.inviteCode ?? "",
    enabled: r.disabledAt === null,
    linkUsedAt: r.inviteLinkUsedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export type FeedbackRow = {
  id: string;
  fromName: string;
  /** Null on a note sent before the sheet asked what it was. */
  kind: FeedbackKind | null;
  message: string;
  createdAt: string;
};

/** Testers' notes from the last week, for the Settings row that leads to them. */
export async function countRecentFeedback(days = 7): Promise<number> {
  return prisma.feedback
    .count({ where: { createdAt: { gte: new Date(Date.now() - days * 24 * 3600 * 1000) } } })
    .catch(() => 0);
}

/** What testers have written, newest first, for Settings → Testers. */
export async function listFeedback(limit = 100): Promise<FeedbackRow[]> {
  const rows = await prisma.feedback.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((r) => ({
    id: r.id,
    fromName: r.fromName,
    kind: isFeedbackKind(r.kind) ? r.kind : null,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
  }));
}
