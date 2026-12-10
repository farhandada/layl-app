/**
 * Fills SourceCredit for every published recitation's source link that has
 * none (lib/source-credit.ts): who posted it and when, or a full mushaf's
 * page. Run at home, never through the proxy; paced one link at a time.
 *
 *   pnpm sources:credits --dry-run     how many links, and an estimate
 *   pnpm sources:credits               fill the missing ones
 *   pnpm sources:credits --again       also re-ask unreachable ones
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { platformOf } from "../lib/credits";
import { recordSourceCredit } from "../lib/source-credit";

const dry = process.argv.includes("--dry-run");
const again = process.argv.includes("--again");
const PACE_MS = 1500;

(async () => {
  const links = (
    await prisma.track.findMany({
      where: { publishedAt: { not: null }, sourceUrl: { startsWith: "http" } },
      select: { sourceUrl: true },
      distinct: ["sourceUrl"],
    })
  ).map((t) => t.sourceUrl!);
  const have = new Map((await prisma.sourceCredit.findMany({ select: { sourceUrl: true, reachable: true } })).map((c) => [c.sourceUrl, c.reachable]));
  const todo = links.filter((u) => !have.has(u) || (again && have.get(u) === false));
  const social = todo.filter((u) => platformOf(u) !== "web").length;
  console.log(`${links.length} source links, ${todo.length} to ask (${social} posts, ${todo.length - social} published files)`);
  // Measured Dec 10 2026: ~4s a post with yt-dlp, a mushaf page once per reciter.
  console.log(`about ${Math.ceil((social * (4000 + PACE_MS)) / 60000)} min`);
  if (dry) return prisma.$disconnect();

  let done = 0, gone = 0, failed = 0;
  for (const url of todo) {
    try {
      const c = await recordSourceCredit(url);
      done++;
      if (!c.reachable) gone++;
      console.log(`${String(done).padStart(4)}  ${c.reachable ? (c.channel ?? c.pageUrl ?? "-") : "UNREACHABLE"}  ${url}`);
    } catch (err) {
      failed++;
      console.warn(`skip  ${url}  ${(err as Error).message.slice(0, 120)}`);
    }
    if (platformOf(url) !== "web") await new Promise((r) => setTimeout(r, PACE_MS));
  }
  console.log(`\n${done} written (${gone} unreachable), ${failed} skipped to ask again`);
  await prisma.$disconnect();
})();
