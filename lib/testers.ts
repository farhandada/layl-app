/**
 * Testers as the owner manages them (Settings → Testers) and as sign-in finds
 * them. Server-only: it reads the database.
 */
import { dropFilesOf } from "@/lib/link-requests";
import { isFeedbackKind, isFeedbackStatus, type FeedbackKind, type FeedbackStatus } from "@/lib/feedback";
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
    select: { id: true, name: true, inviteLinkUsedAt: true, resetsOnSignIn: true },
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
export async function createTester(name: string, db: Pick<typeof prisma, "account"> = prisma) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.account.create({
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
  /** The owner hasn't opened it yet: white with a dot, counted on the Settings row. */
  unread: boolean;
  status: FeedbackStatus | null;
  reply: string | null;
};

/**
 * Notes the owner hasn't opened, for the Settings row that leads to them.
 * It was "the last 7 days" until Dec 15 2026, when notes got read and a
 * status (the owner's pick 7 of mockups/feedback-flow): a week-old note you
 * had read still said new, and an unread one went quiet after a week.
 */
export async function countUnreadFeedback(): Promise<number> {
  return prisma.feedback.count({ where: { readAt: null } }).catch(() => 0);
}

/** What testers have written, newest first, for Settings → Feedback. */
export async function listFeedback(limit = 100): Promise<FeedbackRow[]> {
  const rows = await prisma.feedback.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { account: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    // The tester's name as it is now, so a rename (Settings → Testers) reaches
    // what they wrote before it; the name they had when they sent it once the
    // account is gone.
    fromName: r.account?.name ?? r.fromName,
    kind: isFeedbackKind(r.kind) ? r.kind : null,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
    unread: r.readAt === null,
    status: isFeedbackStatus(r.status) ? r.status : null,
    reply: r.reply,
  }));
}

/**
 * The tutorial account (`Account.resetsOnSignIn`) back to the day it was
 * made, run on every sign-in to it: the owner's way to see first-open as a
 * new tester does, on a real iPhone, after each change to it (Nov 27 2026).
 * First-open shows while `avatar` is null; the rest goes so that every step
 * after the picture (reciters to follow, notifications, the streak) starts
 * empty too. The code itself stays, and so does the link, whose use is
 * forgotten so it works again.
 *
 * Only ever an account flagged for it, and never the owner's: the condition
 * is in each write, so a call with any other id changes nothing.
 */
export async function resetIfTutorial(accountId: string): Promise<boolean> {
  const where = { id: accountId, role: "listener", resetsOnSignIn: true };
  const found = await prisma.account.findFirst({ where, select: { id: true } });
  if (!found) return false;
  const mine = { accountId: found.id };
  await dropFilesOf(found.id);
  await prisma.$transaction([
    // A circle only it is in goes, as leaving would take it (lib/circles.ts).
    prisma.circle.deleteMany({ where: { members: { every: mine } } }),
    prisma.circleMember.deleteMany({ where: mine }),
    // As anyone leaving: a finished juz stays done, with no one's name.
    prisma.circleJuz.updateMany({ where: mine, data: { accountId: null } }),
    prisma.juzHeard.deleteMany({ where: mine }),
    prisma.favorite.deleteMany({ where: mine }),
    prisma.reciterFollow.deleteMany({ where: mine }),
    prisma.clipTaste.deleteMany({ where: mine }),
    prisma.clipThemeTaste.deleteMany({ where: mine }),
    prisma.playlist.deleteMany({ where: mine }),
    prisma.listenDay.deleteMany({ where: mine }),
    prisma.circleListenDay.deleteMany({ where: mine }),
    prisma.reciterListenDay.deleteMany({ where: mine }),
    prisma.trackListenMonth.deleteMany({ where: mine }),
    prisma.trackState.deleteMany({ where: mine }),
    prisma.pushSubscription.deleteMany({ where: mine }),
    prisma.feedback.deleteMany({ where: mine }),
    prisma.linkRequest.deleteMany({ where: mine }),
    prisma.account.updateMany({
      where,
      data: { avatar: null, dailyGoalSeconds: 300, inviteLinkUsedAt: null, dayZone: null, dayZoneCity: null, nextDayZone: null, nextDayZoneAt: null },
    }),
  ]);
  return true;
}
