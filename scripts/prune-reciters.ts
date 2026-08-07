/**
 * Removes reciter profiles with no recitations left.
 *
 * Deleting a recitation now prunes its reciter automatically, so this is for
 * clearing out profiles orphaned before that existed — or after editing tracks
 * onto a different reciter.
 *
 *   pnpm reciters:prune            list what would be removed
 *   pnpm reciters:prune --apply    actually remove them
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { findOrphanedReciters, pruneAllOrphanedReciters } from "../lib/reciter-cleanup";

async function main() {
  const apply = process.argv.includes("--apply");

  const orphans = await findOrphanedReciters();
  if (orphans.length === 0) {
    console.log("No orphaned reciters — nothing to do.");
    return;
  }

  console.log(
    `${orphans.length} reciter(s) have no recitations:\n` +
      orphans.map((r) => `  ${r.name}`).join("\n"),
  );

  if (!apply) {
    console.log("\nRe-run with --apply to remove them.");
    return;
  }

  const removed = await pruneAllOrphanedReciters();
  console.log(`\nRemoved ${removed.length} reciter(s).`);
}

main()
  .catch((err) => {
    console.error("\nFailed:", err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
