import { prisma } from "@/lib/prisma";
import { normalizeInviteCode } from "@/lib/invite-code";
import { LAYL_SPOTS, listenersOnLayl } from "@/lib/invite-group";
import { createTester } from "@/lib/testers";
import { pairOf } from "@/lib/friends";

// Its own file, as lib/circle-newcomer.ts is: making an account pulls in
// server-only code that lib/friends.ts's readers don't need.

/**
 * Someone not on Layl, joining from a friend's link (the owner's pick, Dec
 * 21 2026: "they can join through it"). The account and the friendship are
 * made together or not at all, under the same lock as a circle's newcomer,
 * and they count toward LAYL_SPOTS. The page they joined on said what
 * friends see, so they are marked as told.
 */
export async function joinFriendAsNew(
  rawCode: string,
  name: string,
): Promise<{ accountId: string; friendId: string } | { refused: "gone" | "layl-full" }> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { refused: "gone" };
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('open-join'))`;
    const friend = await tx.account.findUnique({ where: { friendCode: code }, select: { id: true, disabledAt: true } });
    if (!friend || friend.disabledAt) return { refused: "gone" as const };
    if ((await listenersOnLayl(tx)) >= LAYL_SPOTS) return { refused: "layl-full" as const };
    const account = await createTester(name, tx);
    const now = new Date();
    await tx.account.update({ where: { id: account.id }, data: { inviteLinkUsedAt: now, profileNoticeAt: now } });
    await tx.friendship.create({ data: pairOf(account.id, friend.id) });
    return { accountId: account.id, friendId: friend.id };
  });
}
