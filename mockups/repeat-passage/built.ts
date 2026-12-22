/** What was built: `npx tsx mockups/repeat-passage/built.ts <dir>`. Pictures of the running app's own Follow along (dev server on :3000). */
import "dotenv/config";
import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
import { SESSION_COOKIE, createSessionToken } from "../../lib/auth";
import { prisma } from "../../lib/prisma";

const BASE = "http://localhost:3000", DIR = process.argv[2];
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
    const snap = (n: string) => page.waitForTimeout(900).then(() => page.screenshot({ path: `${DIR}/${n}.png` }));
    const tap = (n: number) => page.locator(`[data-ayah="${n}"] > button`).tap();
    await snap("b1");
    await tap(5); await tap(7); await snap("b2");
    await page.locator('[data-ayah="7"]').scrollIntoViewIfNeeded();
    await tap(13); await page.evaluate(() => document.querySelector('[data-ayah="12"]')!.scrollIntoView({ block: "center" })); await snap("b3");
    await tap(7);
    await page.getByRole("button", { name: "5 times" }).tap(); await page.waitForTimeout(2500); await snap("b4");
  } finally { await browser.close(); await prisma.$disconnect(); }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
