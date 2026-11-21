/**
 * Testers as the owner manages them (Settings → Testers) and as sign-in finds
 * them. Server-only: it reads the database.
 */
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
  lastSeenAt: string | null;
  createdAt: string;
};

/** Every tester, newest first, as the Testers screen draws them. */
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
    lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export type FeedbackRow = { id: string; fromName: string; message: string; createdAt: string };

/** What testers have written, newest first, for Settings → Testers. */
export async function listFeedback(limit = 100): Promise<FeedbackRow[]> {
  const rows = await prisma.feedback.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((r) => ({
    id: r.id,
    fromName: r.fromName,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
  }));
}
