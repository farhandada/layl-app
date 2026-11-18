/**
 * Prints the owner's verdicts from Settings → Check timings, worst first, so
 * a complaint about follow-along arrives as "Al-Isra 13 starts late, forced"
 * rather than a feeling. Read-only.
 *
 *   pnpm timings:feedback            # everything not marked Right
 *   pnpm timings:feedback --all      # including Right, for the tally
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";

async function main() {
  const all = process.argv.includes("--all");
  const rows = await prisma.timingFeedback.findMany({
    where: all ? {} : { verdict: { not: "right" } },
    include: { track: { select: { title: true, reciter: { select: { name: true } } } } },
    orderBy: [{ trackId: "asc" }, { ayah: "asc" }],
  });
  const tally = await prisma.timingFeedback.groupBy({ by: ["verdict"], _count: { _all: true } });
  console.log(tally.map((t) => `${t.verdict}: ${t._count._all}`).join("   ") || "no verdicts yet");
  for (const r of rows) {
    console.log(
      `${r.verdict.padEnd(6)} ${r.track.title} — ${r.track.reciter.name}, ayah ${r.ayah}` +
        ` at ${r.startSeconds.toFixed(1)}-${r.endSeconds.toFixed(1)}s [${r.method}] ${r.trackId}`,
    );
  }
  await prisma.$disconnect();
}

main();
