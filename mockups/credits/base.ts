// Base shots of the real app for the credits mock-ups (owner sign-in, iPhone 17 size).
import { launchWebKit } from "../../scripts/webkit-ready";
const OUT = __dirname;
const B = "http://localhost:3000";
(async () => {
  const browser = await launchWebKit();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${B}/api/dev/as?role=owner`);
  await page.goto(`${B}/reciter/cmx88m4to0000fpu3szf96t9c`, { waitUntil: "networkidle" });
  const labels = await page.locator('button[aria-label^="Play "]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  console.log(labels.slice(0, 40).join("\n"));
  const imgs = await page.locator("img").evaluateAll((els) => els.slice(0, 4).map((e) => (e as HTMLImageElement).currentSrc));
  console.log(imgs.join("\n"));
  await page.screenshot({ path: `${OUT}/base-reciter.png` });
  await page.goto(`${B}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/base-admin.png`, fullPage: true });
  await page.goto(`${B}/support`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/base-support.png` });
  await browser.close();
})();
