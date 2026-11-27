import { prisma } from "@/lib/prisma";
import { newInviteCode } from "@/lib/invite-code";

/**
 * A group invite (app/g/[code]): one link, and a name to tap for each tester
 * in it. The owner's ask, Nov 27 2026: the family is invited in one WhatsApp
 * message, and each person "just has to press their name and they're in".
 *
 * A name works once. Anyone who sees the message can open the link, so a name
 * that stayed tappable would sign whoever tapped it in as that person for as
 * long as the message exists; tapping spends that member's own link
 * (`spendInviteLink`), the same once that a tester's own invite has, and the
 * name greys out. Their code goes on working for a second phone or the iPhone
 * Home Screen app, which keeps its own sign-in.
 */

export type GroupMember = { id: string; first: string; joined: boolean };

/** The group by the code in its link, its members oldest first. */
export async function findInviteGroup(code: string) {
  const group = await prisma.inviteGroup.findUnique({
    where: { code },
    select: {
      id: true,
      name: true,
      members: {
        where: { role: "listener" },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, inviteLinkUsedAt: true, disabledAt: true },
      },
    },
  });
  if (!group) return null;
  const members: GroupMember[] = group.members.map((m) => ({
    id: m.id,
    first: m.name.trim().split(/\s+/)[0],
    // Switched off reads the same as taken: nothing to sign in to.
    joined: m.inviteLinkUsedAt !== null || m.disabledAt !== null,
  }));
  return { id: group.id, name: group.name, members };
}

/** Made by script for now (there is one group); no screen makes them. */
export async function createInviteGroup(name: string, accountIds: string[]) {
  const group = await prisma.inviteGroup.create({ data: { name, code: newInviteCode() } });
  await prisma.account.updateMany({ where: { id: { in: accountIds }, role: "listener" }, data: { inviteGroupId: group.id } });
  return group;
}
