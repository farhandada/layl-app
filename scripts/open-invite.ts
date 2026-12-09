// Makes an open invite link (InviteGroup.spots): anyone with it types a first
// name and last initial and joins, until `spots` have. Prints the link.
//   npx tsx --conditions=react-server scripts/open-invite.ts "Instagram" 40
// Against production, the usual override (CLAUDE.md, "Scripts against production").
import "dotenv/config";
import { createInviteGroup } from "@/lib/invite-group";
import { formatInviteCode } from "@/lib/invite-code";
import { prisma } from "@/lib/prisma";

const [name, spots] = [process.argv[2], Number(process.argv[3])];
if (!name || !Number.isInteger(spots) || spots < 1) {
  console.error('usage: tsx scripts/open-invite.ts "<label>" <spots>');
  process.exit(1);
}
createInviteGroup(name, [], spots)
  .then((group) => console.log(`/g/${formatInviteCode(group.code)}  (${spots} spots, "${name}")`))
  .finally(() => prisma.$disconnect());
