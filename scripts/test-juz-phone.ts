/**
 * The circle's Qur'an tab on a phone (WebKit at iPhone size, the dev server):
 * taking a juz, listening to the end of one, giving back, finishing all 30.
 *
 *   pnpm test:juz-phone [folder for pictures]
 *
 * The tab is only there in Ramadan (lib/ramadan.ts): the dev server needs
 * JUZ_SEASON=2026-01-01 in .env.development the rest of the year.
 *
 * Throwaway people, circle, reciter and recitations, deleted after, on a
 * stored file of the library's that is only read. Juz 14 (Al-Hijr, An-Nahl)
 * is heard already but for Al-Hijr's last ayah and An-Nahl's first, so the
 * tick is earned by the real player ending one recitation and moving on to
 * the next, the real report and the real count.
 */
import "dotenv/config";
import { devices, type Page } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { newInviteCode } from "../lib/invite-code";
import { prisma } from "../lib/prisma";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2];
let failed = 0;
function check(label: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(60)} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

async function main() {
  // First: it refuses to start on an idle Mac, and nothing is made before it.
  const browser = await launchWebKit();
  // Two different files: with one for both, the element told the next surah by
  // the address it still held, and a missing count passed (Dec 22 2026).
  const [file, second] = await prisma.track.findMany({
    where: { audioUrl: { startsWith: "/api/files/" }, durationSeconds: { gt: 200 }, publishedAt: { not: null } },
    select: { audioUrl: true, durationSeconds: true },
    distinct: ["audioUrl"],
    orderBy: { durationSeconds: "asc" },
    take: 2,
  });
  if (!second) throw new Error("needs two stored files over 200s in the local library");
  const person = (name: string, avatar?: string) => prisma.account.create({ data: { name: `Juzphone ${name}`, role: "listener", profileNoticeAt: new Date(), ...(avatar ? { avatar } : {}) } });
  const [a, b] = await Promise.all([person("Amina"), person("Bilal")]);
  const circle = await prisma.circle.create({ data: { name: "test-juz-phone", code: newInviteCode(), createdById: a.id, members: { create: [{ accountId: a.id }, { accountId: b.id }] } } });
  const reciter = await prisma.reciter.create({ data: { name: "Test Juz Reciter" } });
  const D = file.durationSeconds;
  const track = (surah: number, name: string, ayat: number, from: { audioUrl: string; durationSeconds: number }, lastAt?: [number, number]) => prisma.track.create({
    data: {
      title: name, reciterId: reciter.id, surahNumber: surah, surahName: name, audioUrl: from.audioUrl, durationSeconds: from.durationSeconds,
      sourceUrl: `https://example.test/juz/${surah}`, publishedAt: new Date(),
      ayahTimings: { version: 6, method: "forced", surahNumber: surah, firstAyah: 1, lastAyah: ayat, coverage: 1,
        timings: Array.from({ length: ayat }, (_, i) => ({ ayah: i + 1, ...(lastAt && i === ayat - 1 ? { startSeconds: lastAt[0], endSeconds: lastAt[1] } : { startSeconds: i, endSeconds: i + 1 }), confidence: 1 })) },
    },
  });
  try {
    await track(15, "Al-Hijr", 99, file, [D - 6, D]);
    await track(16, "An-Nahl", 128, second);
    await prisma.circleJuz.createMany({ data: [
      { circleId: circle.id, juz: 1, accountId: b.id, doneAt: new Date() },
      { circleId: circle.id, juz: 2, accountId: b.id },
    ] });
    const context = await browser.newContext({ ...devices["iPhone 15 Pro"], serviceWorkers: "block",
      // The Home Screen app's room: the whole screen less the clock and the home bar.
      viewport: { width: 393, height: 852 - 59 - 34 } });
    await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("listener", a.id), url: BASE }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // Every button on show in a sheet, by the app's 44px rule.
    const small = () => page.locator('[role="dialog"] button').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute("aria-label") ?? e.textContent ?? "", h: e.getBoundingClientRect().height })).filter((b) => b.h < 44));
    const shot = async (name: string) => { if (OUT) { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${name}.png` }); } };
    const tile = (n: number) => page.getByRole("button", { name: new RegExp(`^Juz ${n}(,|$)`) });
    const label = async (n: number) => (await tile(n).getAttribute("aria-label")) ?? "";
    const is = (n: number, want: string) => page.waitForFunction(([k, w]) => document.querySelector(`[data-quran] button[aria-label^="Juz ${k},"]`)?.getAttribute("aria-label") === w, [n, want] as const, { timeout: 25_000 }).then(() => true, () => false);
    const gone = () => page.locator('[role="dialog"]').waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false);

    await page.goto(`${BASE}/circles/${circle.id}`);
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.waitForLoadState("networkidle").catch(() => {});
    check("the policy's change is said", await page.getByText("Privacy policy updated").waitFor({ timeout: 8000 }).then(() => true, () => false));
    await page.getByRole("button", { name: "Qur’an" }).tap();
    await tile(30).waitFor({ timeout: 10_000 });
    // The sky draws up over 380ms; measured before that, the grid is still low.
    await page.waitForTimeout(600);
    await shot("1-tab");
    const boxes = await page.locator("[data-quran] .grid button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.width, r.height, r.bottom]));
    check("30 juz, each a full touch target", boxes.length === 30 && boxes.every(([w, h]) => w >= 48 && h >= 48), boxes[0]);
    const nav = await page.locator("[data-bottom-stack]").evaluate((e) => e.getBoundingClientRect().top);
    check("all 30 above the tab bar", boxes.every((r) => r[2] <= nav), `last ends ${boxes[29][2]}, bar at ${nav}`);
    check("B's show whose and whether done", (await label(1)) === "Juz 1, Juzphone Bilal, done" && (await label(2)) === "Juz 2, Juzphone Bilal", `${await label(1)} / ${await label(2)}`);

    await tile(2).tap();
    await page.locator('[role="dialog"]').waitFor();
    check("someone else's offers nothing to tap", (await page.locator('[role="dialog"]').getByRole("button", { name: /Take|Give|Mark|Listen/ }).count()) === 0);
    await shot("2-theirs");
    await page.keyboard.press("Escape");
    await gone();

    await tile(14).tap();
    await page.getByRole("button", { name: "Take juz 14" }).waitFor();
    check("what the circle sees is said before the tap", await page.getByText("Your circle sees you have it, and once it’s done.").isVisible());
    await shot("3-take");
    check("no button in the sheet under 44px", (await small()).length === 0, await small());
    await page.getByRole("button", { name: "Take juz 14" }).tap();
    check("taken, it is yours", await is(14, "Juz 14, yours"), await label(14));
    check("and the sheet has gone", await gone());
    await shot("4-taken");

    // All but Al-Hijr's last ayah and An-Nahl's first (99 and 100 of 227).
    await prisma.juzHeard.update({ where: { accountId_juz: { accountId: a.id, juz: 14 } }, data: { heard: "1-98,101-227" } });
    await tile(14).tap();
    await page.getByText(/left$/).waitFor({ timeout: 15_000 });
    check("how much is left, by two short ayat", await page.getByText("1 min left").isVisible(), await page.getByText(/left$/).innerText());
    await shot("5-yours");
    await page.getByRole("button", { name: /^Reciter/ }).tap();
    check("the reciters who have it", await page.getByRole("button", { name: "Test Juz Reciter", exact: true }).isVisible());
    await shot("6-reciters");
    check("no button in the sheet under 44px", (await small()).length === 0, await small());
    await page.getByRole("button", { name: "Test Juz Reciter", exact: true }).tap();
    await page.locator('[role="dialog"][aria-label="Reciter"]').waitFor({ state: "detached", timeout: 5000 });
    await page.getByRole("button", { name: "Listen", exact: true }).tap();
    const at = await page.waitForFunction(() => {
      const el = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
      if (el) el.muted = true;
      return el && !el.paused && el.currentTime > 1 ? el.currentTime : 0;
    }, null, { timeout: 15_000 }).then((h) => h.jsonValue(), () => 0);
    check("Listen starts at the ayah not heard yet", at > D - 6.5 && at < D - 1, `${at}`);
    check("not done while it is still being said", !(await label(14)).includes("done"), await label(14));
    check("through the file's end and into the next, it ticks itself", await is(14, "Juz 14, yours, done"), await label(14));
    check("and says so", await page.getByText("Juz 14 done").isVisible().catch(() => false));
    await shot("7-ticked");
    await pauseAll(page);

    // Taking one, and giving it back.
    await tile(20).tap();
    await page.getByRole("button", { name: "Take juz 20" }).tap();
    await is(20, "Juz 20, yours");
    await gone();
    await tile(20).tap();
    await page.getByRole("button", { name: "Give it back" }).tap();
    check("given back, it is open", await is(20, "Juz 20, open"), await label(20));
    await gone();

    // B takes one meanwhile: the tap here is refused in words.
    await prisma.circleJuz.create({ data: { circleId: circle.id, juz: 21, accountId: b.id } });
    if ((await label(21)) === "Juz 21, open") {
      await tile(21).tap();
      await page.getByRole("button", { name: "Take juz 21" }).tap();
      check("one just taken by someone else says so", await page.getByText("Someone has that one").waitFor({ timeout: 5000 }).then(() => true, () => false));
      await page.keyboard.press("Escape");
      await gone();
    }
    check("and shows as theirs by itself", await is(21, "Juz 21, Juzphone Bilal"), await label(21));

    await prisma.circleJuz.deleteMany({ where: { circleId: circle.id } });
    await prisma.circleJuz.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ circleId: circle.id, juz: i + 1, accountId: i % 2 ? a.id : b.id, doneAt: new Date() })) });
    await page.getByText(/^Finished /).waitFor({ timeout: 25_000 }).catch(() => {});
    check("all 30 done: the day is there", await page.getByText(/^Finished \d+ \w+$/).isVisible());
    await shot("8-finished");
    await page.getByRole("button", { name: "Start again" }).tap();
    await page.locator('[role="dialog"]').getByRole("button", { name: "Start again" }).tap();
    check("started again, all open", await is(30, "Juz 30, open"), await label(30));
    await gone();
    await page.getByRole("button", { name: "Today" }).tap();
    await page.waitForTimeout(700);
    check("Today is as it was", (await page.locator("ol li").count()) === 2 && (await page.locator("[data-quran]").count()) === 0);
    await shot("9-today");
    check("no page errors", errors.length === 0, errors.slice(0, 2));
  } finally {
    await prisma.circle.deleteMany({ where: { name: "test-juz-phone" } });
    await prisma.track.deleteMany({ where: { reciterId: reciter.id } });
    await prisma.reciter.delete({ where: { id: reciter.id } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "Juzphone " } } });
    await prisma.$disconnect();
    await browser.close();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}

async function pauseAll(page: Page) {
  await page.evaluate(() => document.querySelectorAll("audio").forEach((el) => el.pause()));
}

void main();
