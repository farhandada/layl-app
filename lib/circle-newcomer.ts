import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/invite-code";
import { MAX_MEMBERS } from "@/lib/circle-sky";
import { createTester } from "@/lib/testers";
import { LAYL_SPOTS, listenersOnLayl } from "@/lib/invite-group";

// Its own file, not lib/circles.ts: that one is read by the notification pass
// and its scripts, and making an account pulls in server-only code.

/**
 * Someone not on Layl, joining from a friend's circle link (the owner, Dec 14
 * 2026: "available for anyone if a friend shares the circle link"; it was
 * turned down on Nov 29). The account and the membership are made together or
 * not at all, so a full circle never leaves an account with nowhere to be.
 * They count toward LAYL_SPOTS. Their link is marked used, as an open link's
 * joiner's is: their code is what signs the Home Screen app in.
 */
export async function joinCircleAsNew(
  rawCode: string,
  name: string,
): Promise<{ accountId: string; circleId: string } | { refused: "gone" | "circle-full" | "layl-full" }> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { refused: "gone" };
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('open-join'))`;
    const circle = await tx.circle.findUnique({ where: { code }, select: { id: true, _count: { select: { members: { where: { account: { disabledAt: null } } } } } } });
    if (!circle) return { refused: "gone" as const };
    if (circle._count.members >= MAX_MEMBERS) return { refused: "circle-full" as const };
    if ((await listenersOnLayl(tx)) >= LAYL_SPOTS) return { refused: "layl-full" as const };
    const account = await createTester(name, tx);
    // The page they joined on said what the circle sees, their profile
    // included (app/c/[code], CIRCLE_SEES), so they are marked as told and
    // the one-time sheet never comes up over first-open (lib/friends.ts).
    const now = new Date();
    await tx.account.update({ where: { id: account.id }, data: { inviteLinkUsedAt: now, profileNoticeAt: now } });
    await tx.circleMember.create({ data: { circleId: circle.id, accountId: account.id } });
    return { accountId: account.id, circleId: circle.id };
  });
}
