/**
 * A circle finishing the Qur'an together (lib/juz.ts, lib/juz-heard.ts,
 * lib/circle-juz.ts, lib/juz-plan.ts), against the local database with
 * throwaway people and a throwaway circle, deleted after.
 *
 *   pnpm test:juz
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { SURAH_AYAH_COUNTS } from "@/lib/surahs";
import { formatHeard, heardAll, joinRanges, juzOfSurah, juzParts, juzRange, juzSize, parseHeard, placesInJuz, type Range } from "@/lib/juz";
import { ayatHeard, addSpan, juzOpen, juzRest, juzTaken, juzTick, type Span } from "@/lib/juz-heard";
import { addHeard, changeJuz, forgetSeason, openJuzOf } from "@/lib/circle-juz";
import { getCircleBoard, joinCircle, leaveCircle, removeMember } from "@/lib/circles";
import { ramadanSince } from "@/lib/ramadan";
import { newInviteCode } from "@/lib/invite-code";

// Open whatever the day; `season` below tries it shut.
process.env.JUZ_SEASON = "2026-01-01";
let failures = 0;
function check(label: string, ok: boolean, detail: unknown = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok   " : "FAIL "} ${label}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`);
}
const all = Array.from({ length: 30 }, (_, i) => i + 1);

function pure() {
  const since = (day: string) => ramadanSince(day);
  check("shut today and the week before Ramadan", [since("2026-12-22"), since("2027-01-31"), since("2027-02-06")].every((d) => d === null));
  check("open from the first night to a thirtieth fast", ["2027-02-07", "2027-02-20", "2027-03-09"].every((d) => since(d) === "2027-02-07"), since("2027-03-09"));
  check("shut after, and open again next year by itself", since("2027-03-10") === null && since("2028-02-01") === "2028-01-27", since("2028-02-01"));
  const seen = new Set<string>();
  for (const j of all) for (const p of juzParts(j)) for (let a = p.from; a <= p.to; a++) seen.add(`${p.surah}:${a}`);
  const total = SURAH_AYAH_COUNTS.reduce((a, b) => a + b, 0);
  check("30 juz hold every ayah, each once", seen.size === total && total === 6236 && all.reduce((n, j) => n + juzSize(j), 0) === total, seen.size);
  check("juz 4's range reads right", juzRange(4) === "Aal-E-Imran 93 to An-Nisa 23", juzRange(4));
  check("a juz inside one surah names it once", juzRange(2) === "Al-Baqarah 142 to 252", juzRange(2));
  check("juz 30 is 78 to 114 whole", juzParts(30).length === 37 && juzParts(30)[36].to === 6);
  check("Al-Baqarah is in juz 1, 2 and 3", juzOfSurah(2).join() === "1,2,3");
  check("ayat outside the juz are dropped", JSON.stringify(placesInJuz(4, 4, [[20, 40]])) === JSON.stringify([[128, 131]]), placesInJuz(4, 4, [[20, 40]]));
  check("ranges join and come back the same", formatHeard(joinRanges(parseHeard("1-4,9-12"), [[5, 8]])) === "1-12");
  check("all but one is not all", !heardAll(30, [[1, 100], [102, juzSize(30)]]) && heardAll(30, [[1, juzSize(30)]]));

  const t = (ayah: number, startSeconds: number, endSeconds: number) => ({ ayah, startSeconds, endSeconds });
  const four = [t(0, 0, 4), t(1, 4, 14), t(2, 14, 30), t(3, 30, 60), t(4, 60, 70)];
  const heard = (spans: Span[], timed = four) => formatHeard(ayatHeard(spans, timed, 4));
  check("played through, all four", heard([[0, 70]]) === "1-4");
  check("half an ayah is not an ayah", heard([[0, 45]]) === "1-2", heard([[0, 45]]));
  check("an ayah heard in two sittings counts", heard(addSpan(addSpan([], [14, 45]), [44, 70])) === "2-4");
  check("one with no time counts between two that were heard", heard([[0, 70]], [four[1], four[2], four[4]]) === "1-4");
  check("and not where its stretch was skipped", heard([[4, 30], [60, 70]], [four[1], four[2], four[4]]) === "1-2,4-4", heard([[4, 30], [60, 70]], [four[1], four[2], four[4]]));
  check("nor an ayah an edit cut away, which leaves no stretch at all", heard([[0, 70]], [t(1, 4, 14), t(2, 14, 30), t(4, 30, 70)]) === "1-2,4-4", heard([[0, 70]], [t(1, 4, 14), t(2, 14, 30), t(4, 30, 70)]));
  check("a short second saying doesn't stand for the ayah", heard([[60, 65]], [t(4, 20, 30), t(4, 60, 62)]) === "");
}

/** The player's calls, by a clock of our own, with the network stood in for. */
async function player() {
  const sent: { heard: Range[] }[] = [];
  const store = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  g.window = { dispatchEvent: () => true };
  const real = globalThis.fetch;
  const timed = Array.from({ length: 20 }, (_, i) => ({ ayah: i + 1, startSeconds: i * 10, endSeconds: i * 10 + 10 }));
  g.fetch = async (url: string, init?: { body: string }) => {
    if (url.endsWith("/ayat")) return Response.json({ ayat: timed, method: url.includes("whisper") ? "whisper" : "forced", followAlong: !url.includes("badly") });
    sent.push(JSON.parse(init!.body));
    return Response.json({ done: [] });
  };
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const run = async (id: string, moves: (play: (from: number, to: number, step?: number) => void, jump: () => void, wait: (s: number) => void) => void, open = true) => {
    sent.length = 0;
    let now = 1_000_000;
    if (open) juzOpen("a", id, { surah: 2, last: 20, juz: [1] });
    else juzOpen("a", id, null);
    moves(
      (from, to, step = 0.25) => { for (let s = from; s <= to + 1e-9; s += step) { juzTick(id, s, now); now += step * 1000; } },
      () => juzRest(id),
      (s) => { now += s * 1000; },
    );
    juzRest(id);
    await settle();
    return formatHeard(sent.at(-1)?.heard ?? []);
  };
  check("a recitation played through is heard whole", (await run("p1", (play) => play(0, 200))) === "1-20");
  check("…with iOS's once-a-second events too", (await run("p2", (play) => play(0, 200, 1))) === "1-20");
  let got = await run("p3", (play, jump) => { play(0, 20); jump(); play(190, 200); });
  check("a seek to the end counts only what sounded", got === "1-2,20-20", got);
  got = await run("p4", (play) => { play(0, 20); play(190, 200); });
  check("…even where no jump was announced", got === "1-2,20-20", got);
  got = await run("p5", (play, jump, wait) => { play(0, 20); jump(); wait(600); play(100, 120); });
  check("ten minutes paused is not ten minutes heard", got === "1-2,11-12", got);
  got = await run("p6", (play, jump, wait) => { play(0, 15); jump(); wait(60); play(15, 40); });
  check("a pause inside an ayah doesn't lose it", got === "1-4", got);
  await run("p7", (play) => play(0, 200), false);
  check("nothing is sent for someone with no juz here", sent.length === 0, sent.length);
  await run("whisper", (play) => play(0, 200));
  check("a recitation timed by guess counts for nothing", sent.length === 0, sent);
  await run("badly", (play) => play(0, 200));
  check("nor one that reads along badly", sent.length === 0, sent);
  // Taking a juz with something loaded, which sends no new "start".
  let at = 5_000_000;
  const on = (id: string, from: number, to: number) => { for (let s = from; s <= to; s++) { juzTick(id, s, at); at += 1000; } juzRest(id); };
  const lastSent = () => formatHeard(sent.at(-1)?.heard ?? []);
  juzOpen("a", "t1", { surah: 2, last: 20, juz: [1] });
  on("t1", 0, 40);
  await settle();
  juzTaken("a", 9, { id: "t1", surah: 2, last: 20 });
  on("t1", 40, 80);
  await settle();
  check("taking another juz doesn't stop the one being heard", lastSent() === "1-8", lastSent());
  sent.length = 0;
  juzOpen("a", "t2", null);
  on("t2", 0, 50);
  juzTaken("a", 1, { id: "t2", surah: 2, last: 20 });
  on("t2", 50, 80);
  await settle();
  check("taking the one being heard counts from there", lastSent() === "6-8", lastSent());
  check("what was part heard is there after a restart", (store.get("layl:juz-spans") ?? "").includes('"t2"'));
  globalThis.fetch = real;
}

async function circle() {
  const person = (name: string) => prisma.account.create({ data: { name: `Juztest ${name}`, role: "listener" } });
  const [a, b, c] = await Promise.all([person("A"), person("B"), person("C")]);
  const made = await prisma.circle.create({ data: { name: "test-juz circle", code: newInviteCode(), createdById: a.id, members: { create: [{ accountId: a.id }, { accountId: b.id }] } } });
  const second = await prisma.circle.create({ data: { name: "test-juz circle", code: newInviteCode(), createdById: a.id, members: { create: [{ accountId: a.id }] } } });
  const refused = async (p: Promise<unknown>) => p.then(() => 0, (e: { status?: number }) => e.status ?? -1);
  const tile = async (juz: number, circleId = made.id) => (await getCircleBoard(a.id, circleId, "2099-01-01"))!.quran!.tiles[juz - 1];
  try {
    check("someone not in it can't take one", (await refused(changeJuz(c.id, made.id, "take", 5))) === 404);
    check("nor can the owner", (await refused(changeJuz("owner", made.id, "take", 5))) === 404);
    check("there is no juz 31", (await refused(changeJuz(a.id, made.id, "take", 31))) === 400);
    const race = await Promise.all([refused(changeJuz(a.id, made.id, "take", 7)), refused(changeJuz(b.id, made.id, "take", 7))]);
    check("two people tapping one juz: one gets it", race.sort().join() === "0,409", race);
    await changeJuz(a.id, made.id, "take", 4);
    check("A has juz 4", (await tile(4)).holder === a.id);
    for (const act of ["take", "give", "done"] as const) check(`B can't ${act} A's`, (await refused(changeJuz(b.id, made.id, act, 4))) === 409);
    const board = JSON.stringify((await getCircleBoard(b.id, made.id, "2099-01-01"))!.quran);
    check("the circle is sent who and whether, nothing else", !/heard|At"|takenAt/.test(board) && Object.keys(JSON.parse(board).tiles[3]).join() === "juz,holder,done", board.slice(0, 200));

    // Listening: the same juz in two circles, finished by one listen.
    await changeJuz(a.id, second.id, "take", 4);
    check("the player is told of it for its surahs only", (await openJuzOf(a.id, 3)).join() === "4" && (await openJuzOf(a.id, 2)).length === 0 && (await openJuzOf(b.id, 4)).join() !== "4");
    check("most of it is not all of it", (await addHeard(a.id, 3, [[1, 200]])).done.length === 0 && !(await tile(4)).done);
    check("B's listening does nothing for A", (await addHeard(b.id, 4, [[1, 176]])).done.length === 0 && !(await tile(4)).done);
    await addHeard(a.id, 4, [[1, 22]]);
    check("one ayah short is still not done", !(await tile(4)).done);
    const last = await addHeard(a.id, 4, [[23, 23]]);
    check("the last ayah ticks it, in both circles", last.done.join() === "4" && (await tile(4)).done && (await tile(4, second.id)).done);
    check("what was heard is not kept after", (await prisma.juzHeard.count({ where: { accountId: a.id, juz: 4 } })) === 0);
    await changeJuz(a.id, made.id, "undone", 4);
    check("a done one can be put back", !(await tile(4)).done && (await tile(4)).holder === a.id);
    await changeJuz(a.id, made.id, "done", 4);

    // Leaving.
    await changeJuz(b.id, made.id, "take", 10);
    await changeJuz(b.id, made.id, "take", 11);
    await changeJuz(b.id, made.id, "done", 11);
    await leaveCircle(b.id, made.id);
    const [ten, eleven] = [await tile(10), await tile(11)];
    check("someone who leaves: theirs to finish opens, theirs done stays, no face", !ten.holder && !ten.done && !eleven.holder && eleven.done, [ten, eleven]);
    check("…and what they had heard of it goes", (await prisma.juzHeard.count({ where: { accountId: b.id, juz: 10 } })) === 0);
    check("…and listening no longer counts for it", (await openJuzOf(b.id, 9)).length === 0);
    await changeJuz(a.id, made.id, "take", 10);
    check("and someone else can take it", (await tile(10)).holder === a.id);
    const code = (await prisma.circle.findUniqueOrThrow({ where: { id: made.id } })).code;
    await joinCircle(c.id, code);
    await changeJuz(c.id, made.id, "take", 12);
    await removeMember(a.id, made.id, c.id);
    check("someone removed: the same", !(await tile(12)).holder && !(await tile(12)).done);
    await prisma.circleMember.create({ data: { circleId: made.id, accountId: c.id } });
    await changeJuz(c.id, made.id, "take", 12);
    await changeJuz(c.id, made.id, "take", 13);
    await changeJuz(c.id, made.id, "done", 13);
    await prisma.account.delete({ where: { id: c.id } });
    check("an account deleted: the same", !(await tile(12)).holder && !(await tile(12)).done && (await tile(13)).done && !(await tile(13)).holder);

    check("can't start again before all 30", (await refused(changeJuz(a.id, made.id, "again", undefined))) === 409);
    for (const j of all) {
      if ((await tile(j)).done) continue;
      await changeJuz(a.id, made.id, "take", j);
      await changeJuz(a.id, made.id, "done", j);
    }
    const end = (await getCircleBoard(a.id, made.id, "2099-01-01"))!.quran!;
    check("all 30 done has its day", /^\d{4}-\d\d-\d\d$/.test(end.finished ?? ""), end.finished);
    const fresh = (await changeJuz(a.id, made.id, "again", undefined))!;
    check("starting again opens all 30", fresh.tiles.every((t) => !t.done && !t.holder) && fresh.finished === null);
    check("…once: a second tap is refused", (await refused(changeJuz(a.id, made.id, "again", undefined))) === 409);

    // Out of Ramadan, and the year after.
    await changeJuz(a.id, made.id, "take", 6);
    await changeJuz(a.id, made.id, "take", 5);
    await changeJuz(a.id, made.id, "done", 5);
    process.env.JUZ_SEASON = "";
    check("out of Ramadan the board has no juz", (await getCircleBoard(a.id, made.id, "2099-01-01"))!.quran === null);
    check("nothing can be taken", (await refused(changeJuz(a.id, made.id, "take", 8))) === 409);
    check("and the player counts nothing", (await openJuzOf(a.id, 5)).length === 0);
    await prisma.juzHeard.count({ where: { accountId: a.id } }).then((n) => check("something part heard is there to forget", n > 0));
    await forgetSeason();
    check("what was part heard goes with Ramadan", (await prisma.juzHeard.count({ where: { accountId: a.id } })) === 0);
    process.env.JUZ_SEASON = "2027-02-07";
    check("next Ramadan starts with all 30 open", [await tile(5), await tile(6)].every((t) => !t.holder && !t.done));
    process.env.JUZ_SEASON = "2026-01-01";
    await prisma.circleJuz.updateMany({ where: { circleId: made.id, juz: 5 }, data: { takenAt: new Date("2025-03-05T12:00:00Z") } });
    check("a juz done last Ramadan is open", !(await tile(5)).done);
    await changeJuz(a.id, made.id, "take", 5);
    const again5 = await tile(5);
    check("and can be taken again, not done", again5.holder === a.id && !again5.done);
  } finally {
    await prisma.circle.deleteMany({ where: { name: "test-juz circle" } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "Juztest " } } });
    await prisma.$disconnect();
  }
}

void (async () => {
  pure();
  await player();
  await circle();
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
})();
