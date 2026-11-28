/**
 * The tutorial account: a tester whose code wipes it back to new on every
 * sign-in, so first-open can be checked on a real phone after each change
 * to it (lib/testers.ts, resetIfTutorial). The owner's ask, Nov 27 2026.
 *
 *   npx tsx scripts/make-tutorial-account.ts ["Name"]
 *
 * Prints the code. Run again and it prints the same one: there is only ever
 * one such account. Against production, the usual dotenv override (CLAUDE.md).
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { formatInviteCode, inviteLink } from "@/lib/invite-code";
import { createTester } from "@/lib/testers";

async function main() {
  const name = process.argv[2] ?? "Farhan Tutorial";
  let account = await prisma.account.findFirst({ where: { resetsOnSignIn: true, role: "listener" } });
  if (!account) {
    const made = await createTester(name);
    account = await prisma.account.update({ where: { id: made.id }, data: { resetsOnSignIn: true } });
    console.log("made", account.name);
  } else {
    console.log("already there:", account.name);
  }
  console.log("code", formatInviteCode(account.inviteCode!));
  console.log("link", inviteLink("https://layl-app.duckdns.org", account.inviteCode!));
}

main().finally(() => prisma.$disconnect());
