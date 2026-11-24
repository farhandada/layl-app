/**
 * Testers as the owner manages them (Settings → Testers) and as sign-in finds
 * them. Server-only: it reads the database.
 */
import { isFeedbackKind, type FeedbackKind } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { addDays } from "@/lib/streak";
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
 * and the owner then asked that no one's listening be shown as theirs —
 * Hilal (lib/insights.ts) shows it as totals instead.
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

export type RankedTester = { name: string; avatar: string | null };

/**
 * Testers in order of how much they listened over the last seven days, as
 * names alone, for the owner (the owner, Nov 24 2026: "I can just see who
 * listened the most", with no minutes and no times). The seconds are summed
 * here and never leave this function, so the screen has nothing to print but
 * the order. Only testers who listened at all are ranked: a list ending in
 * everyone who heard nothing would be a second, unasked-for report.
 *
 * Seven days rather than all time, so someone who joined last week isn't
 * ranked under the first tester for good. `date` is each phone's own date,
 * so the window's edge is a few hours out either way across time zones.
 */
export async function rankTestersByListening(days = 7): Promise<RankedTester[]> {
  const since = addDays(new Date().toISOString().slice(0, 10), -(days - 1));
  const sums = await prisma.listenDay.groupBy({
    by: ["accountId"],
    where: { date: { gte: since }, secondsListened: { gt: 0 }, account: { role: "listener" } },
    _sum: { secondsListened: true },
  });
  const accounts = await prisma.account.findMany({
    where: { id: { in: sums.map((s) => s.accountId) } },
    select: { id: true, name: true, avatar: true },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return sums
    .map((s) => ({ who: byId.get(s.accountId), seconds: s._sum.secondsListened ?? 0 }))
    .filter((r): r is { who: { id: string; name: string; avatar: string | null }; seconds: number } => !!r.who && r.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds || a.who.name.localeCompare(b.who.name))
    // The picture they chose, so the board reads as people; still no figure.
    .map((r) => ({ name: r.who.name, avatar: r.who.avatar }));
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
