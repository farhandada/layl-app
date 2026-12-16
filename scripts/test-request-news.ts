/**
 * Home's news about what a tester sent from Add (lib/request-news.ts
 * pickAddedNews, lib/link-requests.ts addedNews): "… is here" when their
 * request brought the reciter onto Layl, "added" otherwise, unheard and from
 * the last week only.
 *
 *   pnpm test:request-news
 *
 * The rule is pure; the read runs against the local database with one
 * throwaway tester, two throwaway reciters and their tracks (example.test
 * addresses), deleted whether it passes or not.
 */
import "dotenv/config";

import { prisma } from "@/lib/prisma";
import { createTester } from "@/lib/testers";
import { addedNews } from "@/lib/link-requests";
import { pickAddedNews, ADDED_NEWS_DAYS, type AnsweredRequest } from "@/lib/request-news";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "✓" : "✗"} ${label}${ok || !detail ? "" : `  ${detail}`}`);
  if (!ok) failed++;
}

const DAY = 86_400_000;
const now = new Date("2026-12-16T18:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const a = (o: Partial<AnsweredRequest>): AnsweredRequest => ({
  askedAt: ago(3),
  trackId: "t1",
  reciterId: "r1",
  publishedAt: ago(1),
  heard: false,
  ...o,
});

function pure() {
  console.log("=== the rule ===");
  const old = new Map([["r1", ago(100)]]);
  check("nothing answered, nothing said", pickAddedNews([], old, now) === null);
  check("a known reciter's recitation reads added", pickAddedNews([a({})], old, now)?.kind === "added");
  check("heard already: nothing", pickAddedNews([a({ heard: true })], old, now) === null);
  check(
    `published over ${ADDED_NEWS_DAYS} days ago: nothing`,
    pickAddedNews([a({ publishedAt: ago(ADDED_NEWS_DAYS + 1) })], old, now) === null,
  );
  const brought = new Map([["r1", ago(1)]]);
  const p = pickAddedNews([a({})], brought, now);
  check("a reciter first published after the ask reads is here", p?.kind === "reciter" && p.reciterId === "r1", JSON.stringify(p));
  check(
    "a reciter published before the ask is not brought by it",
    pickAddedNews([a({ askedAt: ago(1), publishedAt: ago(0.5) })], new Map([["r1", ago(2)]]), now)?.kind === "added",
  );
  const both = pickAddedNews(
    [a({ trackId: "t1", publishedAt: ago(2) }), a({ trackId: "t2", reciterId: "r2", publishedAt: ago(1) })],
    new Map([["r1", ago(100)], ["r2", ago(1)]]),
    now,
  );
  check(
    "a brought reciter wins, and answers every fresh recitation",
    both?.kind === "reciter" && both.reciterId === "r2" && both.trackIds.join() === "t2,t1",
    JSON.stringify(both),
  );
  const order = pickAddedNews([a({ trackId: "t1", publishedAt: ago(3) }), a({ trackId: "t2", publishedAt: ago(1) })], old, now);
  check("newest first", order?.trackIds.join() === "t2,t1", JSON.stringify(order));
}

async function rows() {
  console.log("\n=== the read ===");
  const tester = await createTester("test-request-news A");
  const known = await prisma.reciter.create({ data: { name: "Zz request-news known" } });
  const fresh = await prisma.reciter.create({ data: { name: "Zz request-news new" } });
  const url = (n: number) => `https://example.test/request-news/${n}`;
  const track = (n: number, reciterId: string, publishedAt: Date | null) =>
    prisma.track.create({
      data: { reciterId, title: `Zz news ${n}`, audioUrl: `/api/files/zz-news-${n}-${Date.now()}.mp3`, sourceUrl: url(n), durationSeconds: 60, publishedAt, surahNumber: 112 },
    });
  try {
    const t = new Date();
    await track(0, known.id, new Date(t.getTime() - 200 * DAY));
    check("nothing sent: nothing", (await addedNews(tester.id)) === null);

    await prisma.linkRequest.create({ data: { accountId: tester.id, sourceUrl: url(1), createdAt: new Date(t.getTime() - 2 * DAY) } });
    const draft = await track(1, known.id, null);
    check("still a draft: nothing", (await addedNews(tester.id)) === null);

    await prisma.track.update({ where: { id: draft.id }, data: { publishedAt: new Date(t.getTime() - DAY) } });
    const added = await addedNews(tester.id);
    check("published: added, with the recitation", added?.kind === "added" && added.tracks[0]?.id === draft.id, JSON.stringify(added?.kind));

    await prisma.linkRequest.create({ data: { accountId: tester.id, sourceUrl: url(2), status: "declined", createdAt: new Date(t.getTime() - DAY) } });
    await track(2, fresh.id, new Date());
    const stillAdded = await addedNews(tester.id);
    check("a declined request tells nothing", stillAdded?.kind === "added" && stillAdded.tracks.length === 1);

    await prisma.linkRequest.create({ data: { accountId: tester.id, sourceUrl: url(3), createdAt: new Date(t.getTime() - DAY) } });
    await track(3, fresh.id, new Date());
    const here = await addedNews(tester.id);
    check(
      "a request that brought the reciter: is here, answering both",
      here?.kind === "reciter" && here.reciter.id === fresh.id && here.reciter.count === 1 && here.trackIds.length === 2,
      JSON.stringify(here),
    );

    await prisma.reciter.update({ where: { id: fresh.id }, data: { hiddenAt: new Date() } });
    check("a hidden reciter is never announced", (await addedNews(tester.id))?.kind === "added");

    await prisma.trackState.create({ data: { accountId: tester.id, trackId: draft.id, lastPlayedAt: new Date() } });
    check("played since: nothing", (await addedNews(tester.id)) === null);
  } finally {
    await prisma.track.deleteMany({ where: { reciterId: { in: [known.id, fresh.id] } } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-request-news" } } });
    await prisma.reciter.deleteMany({ where: { id: { in: [known.id, fresh.id] } } });
  }
}

async function main() {
  pure();
  await rows();
  await prisma.$disconnect();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

main();
