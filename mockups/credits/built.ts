// The built Credits, "Is this yours?" and Requests, shot in WebKit at iPhone size.
import type { Page } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
const OUT = __dirname;
const B = "http://localhost:3000";
const QAF = "cmx8g08p20000oqu3qt8jpdkq";
const island = `<style>nextjs-portal{display:none!important}.pt-safe{padding-top:50px!important}</style>
  <div style="position:fixed;z-index:999;top:0;left:0;right:0;height:54px;pointer-events:none;font:600 16px -apple-system,system-ui">
  <span style="position:absolute;left:52px;top:18px;color:#fff">9:41</span>
  <span style="position:absolute;left:50%;top:11px;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000"></span></div>`;
async function heal(page: Page) {
  await page.evaluate(() => {
    for (const img of document.querySelectorAll("img")) {
      const m = img.currentSrc.match(/\/api\/files\/(.+)$/);
      if (m && img.naturalWidth === 0) { img.removeAttribute("srcset"); img.src = `https://pub-6c87940e13404e2c8fd0ed034c6eb2f2.r2.dev/${m[1]}`; }
    }
  });
  await page.waitForTimeout(1000);
}
const shot = async (page: Page, name: string) => {
  await heal(page);
  await page.evaluate((h) => document.body.insertAdjacentHTML("beforeend", h), island);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/built-${name}.png` });
};
(async () => {
  const browser = await launchWebKit();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${B}/api/dev/as?role=tester`);
  await page.goto(`${B}/reciter/cmx88m4to0000fpu3szf96t9c`, { waitUntil: "networkidle" });
  await page.evaluate((id) => (document.querySelector(`#track-${id} button[aria-label^="Play "]`) as HTMLElement).click(), QAF);
  await page.waitForFunction(() => { const a = document.querySelector("audio"); return a && !a.paused && a.currentTime > 0.2; }, null, { timeout: 30_000 });
  await page.evaluate(() => { const a = document.querySelector("audio")!; a.muted = true; });
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.waitForTimeout(1200);
  await page.locator('.sheet-rise.z-50 header button[aria-label^="More options for"]').tap();
  await page.getByRole("button", { name: "Credits", exact: true }).tap();
  await page.getByText("YouTube, 13 Jun 2019").waitFor();
  await page.waitForTimeout(700);
  await shot(page, "credits");
  const href = await page.locator('a[data-usage="credits:original"]').getAttribute("href");
  console.log("original opens", href);
  await page.getByRole("button", { name: "Is this yours?" }).tap();
  await page.waitForTimeout(900);
  await page.getByRole("radio", { name: "The channel or masjid" }).tap();
  await page.getByRole("radio", { name: "Change the credit" }).tap();
  await page.locator('input[placeholder="youtube.com/@yourchannel"]').fill("youtube.com/@example-channel");
  await page.locator('input[type="email"]').fill("test@example.test");
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector("form")!.scrollIntoView({ block: "start" }));
  await shot(page, "claim-app");
  await page.getByRole("button", { name: "Send request" }).tap();
  await page.getByText("Request sent").waitFor();
  await page.waitForTimeout(600);
  await shot(page, "claim-sent");

  const pub = await (await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })).newPage();
  await pub.goto(`${B}/claim`, { waitUntil: "networkidle" });
  console.log("public page at", pub.url());
  await pub.locator('input[inputmode="url"]').fill("https://www.youtube.com/watch?v=572sxplSoXY");
  await pub.getByRole("radio", { name: "The reciter" }).tap();
  await pub.getByRole("radio", { name: "Take it down" }).tap();
  await pub.locator('input[placeholder="youtube.com/@yourchannel"]').fill("youtube.com/@example-reciter");
  await pub.locator('input[type="email"]').fill("test2@example.test");
  await shot(pub, "claim-public");
  await pub.getByRole("button", { name: "Send request" }).tap();
  await pub.getByText("Request sent").waitFor();

  await page.goto(`${B}/api/dev/as?role=owner`);
  await page.goto(`${B}/admin`, { waitUntil: "networkidle" });
  await page.getByText("Is this yours?").first().waitFor();
  await shot(page, "owner");
  await browser.close();
})();
