/**
 * Discover's page for four listeners, drawn for real from the local library
 * (lib/clip-feed.ts on lib/clip-rank.ts; the owner's picks, Dec 13 2026):
 * someone new, someone with one reciter liked, with three, and someone who
 * swiped past a reciter three times. What is counted is the pages as they
 * come back, after recordings with no passage have dropped out — the share
 * is dealt by place for exactly that reason.
 *
 *   pnpm test:clip-feed-share      (dev server running, local database only)
 *
 * The local library holds a handful of recordings lit word by word, so the
 * test brings its own: eight throwaway reciters of ten recordings each
 * (sourceUrl https://example.test/…), deleted after. Uses the dev tester:
 * its follows, hearts, Discover taste and listening days are put aside and
 * put back.
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { timeline } from "./clip-feed-fixture";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const PAGES = 40;
const NAME = "Zz Clip Feed Share Test";
const SOURCE = "https://example.test/clip-feed-share/";
let failed = 0;
const check = (label: string, ok: boolean, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(60)} ${detail}`);
};

(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Local database only.");
  const res = await fetch(`${BASE}/api/dev/as?role=tester`, { redirect: "manual" });
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const tester = await prisma.account.findFirst({ where: { role: "listener", name: "Dev tester" }, select: { id: true } });
  if (!cookie || !tester) throw new Error("No dev tester sign-in; is the dev server running?");
  const mine = { accountId: tester.id };

  const kept = {
    follows: await prisma.reciterFollow.findMany({ where: mine }),
    hearts: await prisma.favorite.findMany({ where: mine }),
    tastes: await prisma.clipTaste.findMany({ where: mine }),
    days: await prisma.reciterListenDay.findMany({ where: mine }),
  };
  const clear = async () => {
    await prisma.reciterFollow.deleteMany({ where: mine });
    await prisma.favorite.deleteMany({ where: mine });
    await prisma.clipTaste.deleteMany({ where: mine });
    await prisma.reciterListenDay.deleteMany({ where: mine });
  };
  /** The reciter of every slide on PAGES first pages. */
  const draw = async (only = "") => {
    const voices: string[] = [];
    for (let n = 0; n < PAGES; n++) {
      const r = await fetch(`${BASE}/api/clips${only}`, { headers: { cookie } });
      const clips = ((await r.json()).clips ?? []) as { track: { id: string; reciterId: string } }[];
      voices.push(...clips.map((c) => c.track.reciterId));
    }
    return voices;
  };
  const shareOf = (voices: string[], ids: string[]) => voices.filter((v) => ids.includes(v)).length / Math.max(1, voices.length);
  const left = (trackId: string, seconds: number, sent?: number) =>
    fetch(`${BASE}/api/clips`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ trackId, kind: "left", seconds, sent, length: 90 }),
    });

  await prisma.reciter.deleteMany({ where: { name: { startsWith: NAME } } });
  try {
    await clear();
    const made: string[] = [];
    for (let r = 0; r < 8; r++) {
      const reciter = await prisma.reciter.create({ data: { name: `${NAME} ${r}` } });
      made.push(reciter.id);
      await prisma.track.createMany({
        data: Array.from({ length: 10 }, (_, i) => ({
          reciterId: reciter.id,
          title: "Al-Kawthar",
          audioUrl: `${SOURCE}${r}-${i}.mp3`,
          sourceUrl: `${SOURCE}${r}-${i}`,
          durationSeconds: 60,
          surahNumber: 108,
          publishedAt: new Date(Date.now() - 30 * 86_400_000),
          ayahTimings: timeline(108, 3, 5),
        })),
      });
    }
    // Someone new: every reciter, none far ahead.
    const fresh = await draw();
    const counts = new Map<string, number>();
    for (const v of fresh) counts.set(v, (counts.get(v) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const reciters = ranked.length;
    check("someone new: a page of 8 every time", fresh.length === PAGES * 8, `${fresh.length} slides`);
    check("someone new: many voices", reciters >= 8, `${reciters} reciters in ${fresh.length} slides`);
    check("someone new: nobody takes the feed", ranked[0][1] / fresh.length < 3 / reciters, `most heard ${(100 * ranked[0][1] / fresh.length).toFixed(0)}%, even is ${(100 / reciters).toFixed(0)}%`);

    const [a, b, c, d] = made;
    const trackOf = async (reciterId: string) =>
      (await prisma.track.findFirstOrThrow({ where: { reciterId, publishedAt: { not: null } }, select: { id: true } })).id;

    // One liked, by listening: two passages stayed on for a minute.
    await left(await trackOf(a), 60);
    await left(await trackOf(a), 60);
    const row = await prisma.clipTaste.findUnique({ where: { accountId_reciterId: { accountId: tester.id, reciterId: a } } });
    check("two minute-long listens are stored as 2", Math.abs((row?.stay ?? 0) - 2) < 0.01 && row?.pass === 0, `stay ${row?.stay.toFixed(2)} pass ${row?.pass}`);
    const one = shareOf(await draw(), [a]);
    check("one liked: about 1 slide in 4", one > 0.2 && one < 0.34, `${(100 * one).toFixed(0)}% (was ${(100 * shareOf(fresh, [a])).toFixed(0)}% new)`);

    // Three liked: one by listening, one followed, one hearted.
    await prisma.reciterFollow.create({ data: { accountId: tester.id, reciterId: b } });
    await prisma.favorite.create({ data: { accountId: tester.id, trackId: await trackOf(c) } });
    const three = shareOf(await draw(), [a, b, c]);
    check("three liked: about 7 slides in 10", three > 0.62 && three < 0.78, `${(100 * three).toFixed(0)}% (was ${(100 * shareOf(fresh, [a, b, c])).toFixed(0)}% new)`);

    // A liked reciter most of whose recordings hold no passage (one
    // reciter's 114 hold seven): the places are dealt on the finished page,
    // so he and the other two still get their 7 in 10.
    await prisma.track.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        reciterId: a,
        title: "Al-Mulk",
        audioUrl: `${SOURCE}empty-${i}.mp3`,
        sourceUrl: `${SOURCE}empty-${i}`,
        durationSeconds: 60,
        surahNumber: 67,
        publishedAt: new Date(Date.now() - 30 * 86_400_000),
        // The first five ayat of Al-Mulk: its section runs to 14, so no passage.
        ayahTimings: timeline(67, 5, 8),
      })),
    });
    const sparse = await draw();
    check("…with one of them holding a passage in 1 recording of 7", shareOf(sparse, [a, b, c]) > 0.62 && shareOf(sparse, [a, b, c]) < 0.78,
      `${(100 * shareOf(sparse, [a, b, c])).toFixed(0)}%, the sparse one ${(100 * shareOf(sparse, [a])).toFixed(0)}%`);
    check("…and every page still 8", sparse.length === PAGES * 8, `${sparse.length} slides`);
    await prisma.track.deleteMany({ where: { sourceUrl: { startsWith: `${SOURCE}empty-` } } });

    // The Following tab is one draw: a followed reciter being swiped past
    // comes up less there, not more.
    await prisma.reciterFollow.create({ data: { accountId: tester.id, reciterId: d } });
    const evenly = shareOf(await draw("?only=following"), [d]);
    const dTrack = await trackOf(d);
    await left(dTrack, 2);
    await left(dTrack, 2);
    const refused = shareOf(await draw("?only=following"), [d]);
    check("Following: two followed, evenly", evenly > 0.4 && evenly < 0.6, `${(100 * evenly).toFixed(0)}%`);
    check("Following: the one swiped past twice comes up less", refused < 0.3, `${(100 * refused).toFixed(0)}%`);
    await prisma.reciterFollow.deleteMany({ where: { ...mine, reciterId: d } });
    await prisma.clipTaste.deleteMany({ where: { ...mine, reciterId: d } });

    // A visit told in two parts is one listen: left for another app 20s
    // in, come back to and heard out.
    const e = made[4];
    const eTrack = await trackOf(e);
    await left(eTrack, 20);
    await left(eTrack, 90, 20);
    const parts = await prisma.clipTaste.findUnique({ where: { accountId_reciterId: { accountId: tester.id, reciterId: e } } });
    check("a visit reported in two parts is stored as 1", Math.abs((parts?.stay ?? 0) - 1) < 0.01 && parts?.heard === 1, `stay ${parts?.stay.toFixed(2)} heard ${parts?.heard}`);

    // Swiped past three times: nearly gone.
    const before = shareOf(fresh, [d]);
    const t = await trackOf(d);
    for (let i = 0; i < 3; i++) await left(t, 2);
    const run = await prisma.clipTaste.findUnique({ where: { accountId_reciterId: { accountId: tester.id, reciterId: d } } });
    check("three quick swipes are stored as a run of 3", Math.abs((run?.pass ?? 0) - 3) < 0.01 && Math.abs((run?.quickRun ?? 0) - 3) < 0.01, `pass ${run?.pass.toFixed(2)} run ${run?.quickRun.toFixed(2)}`);
    await prisma.reciterFollow.deleteMany({ where: mine });
    await prisma.favorite.deleteMany({ where: mine });
    await prisma.clipTaste.deleteMany({ where: { ...mine, reciterId: a } });
    const faded = shareOf(await draw(), [d]);
    check("swiped past three times: nearly gone", faded < before / 4, `${(100 * faded).toFixed(1)}% of slides (was ${(100 * before).toFixed(1)}%)`);
  } finally {
    await clear();
    await prisma.reciter.deleteMany({ where: { name: { startsWith: NAME } } });
    const stray = await prisma.track.count({ where: { sourceUrl: { startsWith: SOURCE } } });
    check("the throwaway recordings are gone", stray === 0, `${stray} left`);
    if (kept.follows.length) await prisma.reciterFollow.createMany({ data: kept.follows });
    if (kept.hearts.length) await prisma.favorite.createMany({ data: kept.hearts });
    if (kept.tastes.length) await prisma.clipTaste.createMany({ data: kept.tastes });
    if (kept.days.length) await prisma.reciterListenDay.createMany({ data: kept.days });
    await prisma.$disconnect();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
