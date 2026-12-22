/** Repeat a passage, Dec 22 2026: `npx tsx mockups/repeat-passage/make.ts [flow]`. Now + three, or the pick's four moments, drawn on the running app's own Follow along (dev server on :3000). */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
import { SESSION_COOKIE, createSessionToken } from "../../lib/auth";
import { prisma } from "../../lib/prisma";
import { box } from "./box";
import { draw } from "./draw";

const BASE = "http://localhost:3000", DIR = `${process.cwd()}/mockups/repeat-passage`;
async function main() {
  const track = await prisma.track.findFirstOrThrow({ where: { surahNumber: 55, reciter: { name: "Maher Al-Muaiqly" }, publishedAt: { not: null } }, select: { reciterId: true, ayahTimings: true } });
  const t = (track.ayahTimings as { timings: { ayah: number; startSeconds: number }[] }).timings;
  const at = t.find((x) => x.ayah === 6)!.startSeconds + 1;
  const tester = await prisma.account.findFirstOrThrow({ where: { name: "Dev tester" } });
  const browser = await launchWebKit();
  try {
    const context = await browser.newContext({ ...devices["iPhone 15 Pro"], viewport: { width: 393, height: 852 }, serviceWorkers: "block" });
    await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("listener", tester.id), url: BASE }]);
    await context.addInitScript(() => localStorage.setItem("layl:policy-told", "errors juz"));
    // tsx names its helpers through this; the page has none.
    await context.addInitScript("globalThis.__name = (f) => f");
    const page = await context.newPage();
    // A picture, not a play: nothing is counted for anyone.
    await page.route("**/api/plays*", (r) => r.fulfill({ json: {} }));
    await page.goto(`${BASE}/reciter/${track.reciterId}`);
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}*::-webkit-scrollbar{display:none}*{caret-color:transparent!important}.pt-safe{padding-top:59px!important}.pb-safe{padding-bottom:34px!important}" });
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.getByRole("button", { name: /^Play Ar-Rahman/ }).first().tap();
    await page.waitForFunction(() => { const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])"); if (a) a.muted = true; return a && !a.paused && a.currentTime > 0.3; }, null, { timeout: 15000 });
    await page.getByRole("button", { name: "Open now playing" }).tap();
    await page.getByText("Follow along", { exact: true }).tap();
    await page.evaluate((s) => { const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!; a.currentTime = s; }, at);
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.pause());
    await page.getByRole("button", { name: "Repeat this ayah" }).tap();
    await page.waitForTimeout(900);
    const shots: string[] = [];
    const FLOW = process.argv[2] === "flow";
    const snap = async (name: string) => { await page.waitForTimeout(900); shots.push((await page.screenshot({ path: `${DIR}/${name}.png` })).toString("base64")); };
    if (FLOW) {
      await page.evaluate(box, { from: 6, to: 6, dots: true });
      await snap("flow-1");
      await page.evaluate(box, { from: 5, to: 7, dots: true, title: "Repeat ayah 5 to 7" });
      await snap("flow-2");
      await page.evaluate(box, { from: 5, to: 13, dots: true, title: "Repeat ayah 5 to 13", scrollTo: 12 });
      await snap("flow-3");
      await page.getByRole("button", { name: "5 times" }).tap();
      await page.waitForTimeout(900);
      await page.evaluate((s) => { const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!; a.currentTime = s; a.pause(); }, at);
      await page.waitForTimeout(1200);
      await page.evaluate(box, { from: 5, to: 7, dots: false, chip: "2 of 5", scrollTo: 6 });
      await snap("flow-4");
    } else for (const k of [0, 1, 2, 3]) {
      if (k) { await page.evaluate(draw, k); await page.waitForTimeout(900); }
      shots.push((await page.screenshot({ path: `${DIR}/${k}.png` })).toString("base64"));
    }
    if (process.env.DUMP) console.log(await page.evaluate(() => document.querySelector('[role="dialog"]')?.outerHTML));
    const names = FLOW ? ["Tap Repeat", "Tap ayah 5, then 7", "A long passage", "Repeating"] : ["Now", "1  On the page", "2  Ayah strip", "3  From and to"];
    const html = `<meta charset=utf8><style>body{margin:0;background:#05080c;font-family:-apple-system,system-ui;color:#f4f4f5;padding:44px 40px 40px;width:1698px;display:flex;gap:42px}.c{width:393px}h2{font-size:27px;margin:0 0 20px;font-weight:650;text-align:center}.p{position:relative;width:393px;height:852px;border-radius:54px;overflow:hidden;box-shadow:0 0 0 2px #2c3743,0 0 0 9px #10161d}.p img{width:100%;display:block}.i{position:absolute;top:11px;left:134px;width:125px;height:37px;border-radius:20px;background:#000}.k{position:absolute;top:19px;left:50px;font-weight:600;font-size:17px}.b{position:absolute;bottom:8px;left:127px;width:139px;height:5px;border-radius:3px;background:#f4f4f5}</style>${shots.map((s, i) => `<div class=c><h2>${names[i]}</h2><div class=p><img src="data:image/png;base64,${s}"><div class=i></div><div class=k>9:41</div><div class=b></div></div></div>`).join("")}`;
    writeFileSync(`${DIR}/${FLOW ? "flow" : "options"}.html`, html);
    const sheet = await browser.newPage({ viewport: { width: 1778, height: 1010 }, deviceScaleFactor: 1.5 });
    await sheet.setContent(html); await sheet.waitForTimeout(400);
    await sheet.screenshot({ path: `${DIR}/${FLOW ? "flow" : "options"}.png`, fullPage: true });
  } finally { await browser.close(); await prisma.$disconnect(); }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
