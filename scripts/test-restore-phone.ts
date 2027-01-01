/**
 * A streak lost and won back, on a phone (WebKit at iPhone size, the dev
 * server): the scene that opens by itself once, leaving it, Restore, the
 * minutes coming in from the real player's own reports, and the win.
 *
 *   pnpm test:restore-phone [folder for pictures]
 *
 * Misses are won back from lib/streak.ts's WIN_BACK_FROM on; before that day
 * the dev server needs WIN_BACK_FROM=2026-12-01 in .env.development.
 *
 * A throwaway account, deleted after; the recitation it plays is the
 * library's own and is only read (its play count is put back).
 */
import "dotenv/config";
import { devices, type Page } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";
import { addDays } from "../lib/streak";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2];
let failed = 0;
function check(label: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(62)} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}
const today = new Date().toLocaleDateString("en-CA");

/** Twelve days met, yesterday missed. */
async function lose(accountId: string, days = 12) {
  await prisma.listenDay.deleteMany({ where: { accountId } });
  await prisma.listenDay.createMany({
    data: Array.from({ length: days }, (_, i) => ({ accountId, date: addDays(today, -2 - i), secondsListened: 400, goalSeconds: 300 })),
  });
}

/** What the moon does from `click` until the scene is gone, frame by frame. */
function followMoon(page: Page, click: string) {
  return page.evaluate(async (name) => {
    const root = document.querySelector<HTMLElement>(".fixed[role='dialog']")!;
    const target = document.querySelector<HTMLElement>("[data-moon-lands]")!;
    const moon = [...root.children].find((c) => (c as HTMLElement).style.width === "0px")!.querySelector("svg")!;
    if (name) [...root.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!.click();
    const t0 = performance.now();
    let both = 0, frames = 0, last = moon.getBoundingClientRect(), gone = 0, left = 0;
    const rest = last.top;
    while (performance.now() - t0 < 6000) {
      await new Promise((r) => requestAnimationFrame(r));
      if (!root.isConnected) { gone = performance.now() - t0; break; }
      const m = moon.getBoundingClientRect();
      frames++;
      if (!left && Math.abs(m.top - rest) > 2) left = performance.now() - t0;
      const t = target.getBoundingClientRect();
      const off = Math.hypot(m.left + m.width / 2 - t.left - t.width / 2, m.top + m.height / 2 - t.top - t.height / 2);
      if (left && off > 6 && getComputedStyle(target).opacity !== "0" && frames > 2) both++;
      last = m;
    }
    const t = target.getBoundingClientRect();
    return {
      left: Math.round(left), gone: Math.round(gone), frames, both,
      off: Math.round(Math.hypot(last.left + last.width / 2 - t.left - t.width / 2, last.top + last.height / 2 - t.top - t.height / 2)),
      size: Math.round(Math.abs(last.width - t.width)),
      shown: getComputedStyle(target).opacity,
    };
  }, click);
}

async function main() {
  const browser = await launchWebKit();
  const before = await prisma.track.findMany({ select: { id: true, playCount: true, lastPlayedAt: true } });
  const person = (name: string) => prisma.account.create({ data: { name: `Restorephone ${name}`, role: "listener", profileNoticeAt: new Date(), avatar: "initial::green" } });
  const [a, b] = await Promise.all([person("Amina"), person("Bilal")]);
  try {
    // Three figures on the second, for the small phones.
    await Promise.all([lose(a.id), lose(b.id, 120)]);
    const open = async (viewport: { width: number; height: number }, who = a.id) => {
      const context = await browser.newContext({ ...devices["iPhone 15 Pro"], serviceWorkers: "block", viewport });
      await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("listener", who), url: BASE }]);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none!important}</style>")));
      return page;
    };
    let n = 0;
    const shot = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` }); };
    // Short and small phones, and a three-figure streak: nothing on anything else.
    const smallPhones = async () => {
    for (const size of [{ width: 320, height: 568 }, { width: 430, height: 932 }, { width: 375, height: 667 }]) {
      const small = await open(size, b.id);
      await small.goto(`${BASE}/`);
      const s = small.getByRole("dialog", { name: "You’ve lost your streak" });
      await s.waitFor({ timeout: 15_000 });
      await small.waitForTimeout(500);
      await small.touchscreen.tap(size.width / 2, 200);
      await small.waitForTimeout(400);
      const box = await small.evaluate((body) => {
        // As text: tsx wraps a named function in a helper the page has not got.
        const rect = new Function("e", body) as (e: Element) => DOMRect;
        const root = document.querySelector("[role='dialog']")!;
        const texts = [...root.querySelectorAll("svg[role='img'] text")].filter((e) => getComputedStyle(e.parentElement!).opacity !== "0");
        return {
          count: rect(root.querySelector("p")!.parentElement!.parentElement!).bottom,
          moon: rect([...root.children].find((c) => (c as HTMLElement).style.width === "0px")!.querySelector("circle:nth-of-type(2)")!).top,
          words: rect(root.querySelector("h2")!).top,
          heading: rect(root.querySelector("h2")!).height,
          row: Math.max(...texts.map((e) => rect(e).bottom)),
          button: rect([...root.querySelectorAll("button")].at(-1)!).top,
        };
      }, "return e.getBoundingClientRect()");
      check(`${size.width}x${size.height}: the count, the moon, the words and the button keep clear`, box.count <= box.moon && box.row <= box.button && box.heading < 40, box);
      await shot(small, `${size.width}`);
      // Restored on the last of them, whose card then has the longest line.
      await s.getByRole("button", { name: size.width === 375 ? "Restore 120 days" : "Close" }).tap();
      await s.waitFor({ state: "detached" });
      await small.waitForTimeout(300);
      const cut = await small.locator("button:has([data-moon-lands]) .truncate").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
      // 320 is a small iPhone with Display Zoom on, where "120-day streak" is cut too.
      if (size.width > 320) check(`${size.width}x${size.height}: the card's words fit`, cut.length === 0, cut);
      await shot(small, `${size.width}-card`);
      if (size.width === 430) {
        // The evening reminder's own address (components/streak-waiting.tsx).
        await small.goto(`${BASE}/#streak`);
        check("the reminder's tap opens Restore, not the goal's scene", (await s.waitFor({ timeout: 8000 }).then(() => true, () => false)) && (await small.getByRole("dialog").count()) === 1);
      }
      await small.context().close();
    }
    };

    const story = async () => {
    const page = await open({ width: 393, height: 852 });
    const errors: string[] = [];
    // WebKit's words for a request cut off because the test itself left the page.
    page.on("pageerror", (e) => /due to access control checks/.test(String(e)) || errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && /hydrat|Warning|did not match/i.test(m.text()) && errors.push(m.text().slice(0, 200)));
    const scene = page.getByRole("dialog", { name: "You’ve lost your streak" });
    const card = page.locator("button:has([data-moon-lands])");
    const says = async () => ((await card.innerText()) ?? "").split("\n").slice(0, 2).join(" / ");
    const reads = (want: string) => page.waitForFunction((w) => document.querySelector("button:has([data-moon-lands])")?.textContent?.includes(w), want, { timeout: 8000 }).then(() => true, () => false);

    await page.goto(`${BASE}/`);
    check("it opens by itself on Home", await scene.waitFor({ timeout: 15_000 }).then(() => true, () => false));
    for (const at of [700, 1500, 800, 900, 900, 1200, 1300]) { await page.waitForTimeout(at); await shot(page, "lost"); }
    const restore = scene.getByRole("button", { name: "Restore 12 days" });
    check("the offer is the goal and its double", (await scene.getByRole("img", { name: "5 minutes, doubled to 10" }).count()) === 1);
    check("Restore and Close are full touch targets", ((await restore.boundingBox())?.height ?? 0) >= 48 && ((await scene.getByRole("button", { name: "Close" }).boundingBox())?.height ?? 0) >= 48);

    const dark = await followMoon(page, "Close");
    check("Close: the dark moon goes home to the card", dark.off <= 1 && dark.size <= 1 && dark.both === 0 && dark.shown === "1", dark);
    check("the card offers it still", await reads("Restore 12 days"), await says());
    await shot(page, "card-offer");
    await page.reload();
    await page.waitForTimeout(3500);
    check("once a day by itself", (await scene.count()) === 0);

    await card.tap();
    await scene.waitFor();
    await page.waitForTimeout(600);
    await page.touchscreen.tap(196, 300);
    check("a tap skips to the offer", await page.waitForFunction(() => [...document.querySelectorAll("[role='dialog'] button")].some((e) => e.textContent === "Restore 12 days" && getComputedStyle(e.parentElement!).opacity === "1"), null, { timeout: 1000 }).then(() => true, () => false));
    const sounding = () => page.evaluate(() => [...document.querySelectorAll("audio")].some((x) => !x.paused));
    const posted = page.waitForResponse((r) => r.url().endsWith("/api/streak/restore"));
    const following = followMoon(page, "Restore 12 days");
    await page.waitForTimeout(1500);
    await shot(page, "restoring");
    const back = await following;
    check("Restore: taken on", (await posted).status() === 200);
    check("Restore: the moon stays two seconds, then goes home", back.left > 2000 && back.left < 3200 && back.off <= 1 && back.both === 0, back);
    check("Restore: the recitation plays", await sounding());
    check("Restore: the full player stays shut", (await page.locator('[aria-label="Close now playing"]').count()) === 0);
    check("the card counts the double down", /^Restoring 12 days \/ (10|9) min to go today$/.test(await says()), await says());
    await shot(page, "card-restoring");
    const cutHere = await card.locator(".truncate").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
    check("…and its words fit", cutHere.length === 0, cutHere);

    await card.tap();
    const taken = page.getByRole("dialog", { name: "Restoring your 12-day streak" });
    check("tapped again it opens on the bar", await taken.waitFor({ timeout: 2000 }).then(() => true, () => false));
    await page.waitForTimeout(500);
    await shot(page, "taken");
    await taken.getByRole("button", { name: "Keep listening" }).tap();
    await taken.waitFor({ state: "detached" });
    check("…and leaves it playing", await sounding());

    // Past the goal: nothing. Past the double: the win, on a real report.
    await prisma.listenDay.update({ where: { accountId_date: { accountId: a.id, date: today } }, data: { secondsListened: 296 } });
    await page.waitForTimeout(17_000);
    check("the goal alone is no moment", (await page.getByRole("dialog").count()) === 0);
    await prisma.listenDay.update({ where: { accountId_date: { accountId: a.id, date: today } }, data: { secondsListened: 596 } });
    const won = page.getByRole("dialog", { name: "Your streak is back: 14 days" });
    check("the double brings it back", await won.waitFor({ timeout: 20_000 }).then(() => true, () => false));
    for (const at of [100, 300, 400, 500, 400, 500, 900]) { await page.waitForTimeout(at); await shot(page, "won"); }
    const home = await followMoon(page, "Keep listening");
    check("Keep listening: the moon goes home", home.off <= 1 && home.both === 0 && home.shown === "1", home);
    check("the card has the streak again", await reads("14-day streak"), await says());
    const yesterday = addDays(today, -1);
    const inWeek = new Date(`${today}T12:00`).getDay() === 0 ? 0 : 1;
    check("the day won back is ringed on Home", (await card.locator("[data-won]").count()) === inWeek);
    check("…still playing", await sounding());
    await shot(page, "card-won");
    await page.reload();
    await page.waitForTimeout(3500);
    await card.tap();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(900);
    check("…and in the streak sheet", (await page.locator("[role='dialog'] [data-won]").count()) === inWeek);
    await shot(page, "sheet-won");
    await page.goto(`${BASE}/account`);
    if (yesterday.slice(0, 7) === today.slice(0, 7)) {
      const day = page.locator(`[data-day="${yesterday}"]`).first();
      const ring = await day.locator("> *").first().evaluate((e) => getComputedStyle(e).boxShadow);
      check("…and on the calendar", /1\.5px inset/.test(ring), ring);
      await day.scrollIntoViewIfNeeded();
      await shot(page, "calendar-won");
    }
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(3000);
    check("neither comes back", (await page.getByRole("dialog").count()) === 0);
    check("no errors on the page", errors.length === 0, errors[0] ?? "");
    await page.context().close();
    };
    // The new-feature moment, for someone here before a miss could be won back.
    const news = async () => {
      const c = await person("Musa");
      try {
        await prisma.account.update({ where: { id: c.id }, data: { createdAt: new Date("2026-01-01") } });
        await prisma.listenDay.createMany({ data: [0, 1, 2].map((n) => ({ accountId: c.id, date: addDays(today, -n), secondsListened: 400, goalSeconds: 300 })) });
        const phone = await open({ width: 320, height: 568 }, c.id);
        await phone.goto(`${BASE}/`);
        const scene = phone.getByRole("dialog", { name: "New feature: miss a day, win it back" });
        check("new feature: it opens by itself on Home", await scene.waitFor({ timeout: 15_000 }).then(() => true, () => false));
        await phone.touchscreen.tap(160, 200);
        await phone.waitForTimeout(400);
        check("new feature: never mentions the cloud", !/cloud/i.test(await scene.innerText()));
        const at = await scene.evaluate((root) => [...root.querySelectorAll("p, h2, button")].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }));
        check("new feature: nothing on anything else at 320", at.every((b, i) => i === 0 || b[0] >= at[i - 1][1]), at);
        await shot(phone, "news-320");
        const home = await followMoon(phone, "Got it");
        check("new feature: Got it sends the moon home", home.off <= 1 && home.both === 0 && home.shown === "1", home);
        await phone.reload();
        await phone.waitForTimeout(3500);
        check("new feature: once", (await phone.getByRole("dialog").count()) === 0);
        await phone.context().close();
      } finally {
        await prisma.account.delete({ where: { id: c.id } });
      }
    };
    await Promise.all([story(), smallPhones(), news()]);
  } finally {
    await browser.close();
    await prisma.account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    for (const was of before) {
      await prisma.track.updateMany({ where: { id: was.id, playCount: { not: was.playCount } }, data: { playCount: was.playCount, lastPlayedAt: was.lastPlayedAt } });
    }
    await prisma.$disconnect();
  }
  console.log(failed ? `\n${failed} check(s) failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}
main();
