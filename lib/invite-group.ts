import { prisma } from "@/lib/prisma";
import { newInviteCode } from "@/lib/invite-code";
import { createTester } from "@/lib/testers";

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
      spots: true,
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
  // An open link's page never lists who joined: they are strangers to each
  // other, and the names are only for the owner's Testers screen.
  if (group.spots !== null) {
    const taken = await listenersOnLayl();
    return { id: group.id, name: group.name, members: [], spots: group.spots, taken, spotsLeft: Math.max(0, group.spots - taken) };
  }
  return { id: group.id, name: group.name, members, spots: null, taken: null, spotsLeft: null };
}

/**
 * Everyone on Layl so far, against an open link's spots: the owner, Dec 9
 * 2026, "we alr have a good amt o users... we just want 40", so the 40 is
 * the whole app, not this link's joiners. The page said only what was left
 * ("28 spots left") until Dec 11 2026, when the owner raised the link to 45
 * and asked for the count out of the total ("41 out of 45"). Not the owner, not the one
 * tutorial account, not anyone switched off (switching one off frees a spot).
 */
export async function listenersOnLayl(db: Pick<typeof prisma, "account"> = prisma) {
  return db.account.count({ where: { role: "listener", resetsOnSignIn: false, disabledAt: null } });
}

/**
 * What an open link's two boxes make: "Farah D.", the way a friend sees you
 * on a circle (the owner's pick, Dec 9 2026: mock-up 1's boxes, worded "As
 * friends will see you"). Letters of any script, spaces, hyphens and
 * apostrophes in the first name (Abdur-Rahman, Mu'adh); one letter for the
 * initial. Null for anything else, which the page asks for again.
 */
export function openName(first: unknown, initial: unknown): string | null {
  if (typeof first !== "string" || typeof initial !== "string") return null;
  const f = first.trim().replace(/\s+/g, " ");
  const i = initial.trim().replace(/\.$/, "");
  if (!/^\p{L}[\p{L}\p{M}' -]{0,23}$/u.test(f)) return null;
  if (!/^\p{L}$/u.test(i)) return null;
  const cap = f.charAt(0).toLocaleUpperCase() + f.slice(1);
  return `${cap} ${i.toLocaleUpperCase()}.`;
}

/**
 * How many listeners Layl takes, counted by `listenersOnLayl`, for joins
 * that aren't through an open link: a circle's (lib/circles.ts). The owner,
 * Dec 14 2026: "make the cap 50 now, they count toward cap". An open link
 * carries its own number (InviteGroup.spots), set to the same.
 */
export const LAYL_SPOTS = 50;

/**
 * A new listener on an open link, or null once its spots are gone. The count
 * and the create happen under one lock, so two taps on the last spot can't
 * both get it. The link is spent as they join, like a group
 * name's tap: their code is what signs the Home Screen app in.
 */
export async function joinOpenGroup(groupId: string, name: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('open-join'))`;
    const group = await tx.inviteGroup.findUnique({ where: { id: groupId }, select: { spots: true } });
    if (!group || group.spots === null || (await listenersOnLayl(tx)) >= group.spots) return null;
    const account = await createTester(name, tx);
    return tx.account.update({
      where: { id: account.id },
      data: { inviteGroupId: groupId, inviteLinkUsedAt: new Date() },
      select: { id: true },
    });
  });
}

/** Made by script for now (`scripts/open-invite.ts` for an open one); no screen makes them. */
export async function createInviteGroup(name: string, accountIds: string[], spots: number | null = null) {
  const group = await prisma.inviteGroup.create({ data: { name, code: newInviteCode(), spots } });
  await prisma.account.updateMany({ where: { id: { in: accountIds }, role: "listener" }, data: { inviteGroupId: group.id } });
  return group;
}
