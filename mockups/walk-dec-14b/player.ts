import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const browser = await launchWebKit({ headless: true });
  // An iPhone 15's screen less its safe areas (852 - 47 - 34).
  const context = await browser.newContext({ ...devices["iPhone 15"], viewport: { width: 393, height: 771 } });
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  await page.request.get("http://localhost:3000/api/dev/as?role=tester", { maxRedirects: 0 });
  await page.goto("http://localhost:3000/surah/36");
  await page.waitForTimeout(1500);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")?.pause());
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.screenshot({ path: new URL(`player-${process.argv[2]}.png`, import.meta.url).pathname });
  console.log(await page.evaluate(() => {
    const seek = document.querySelector<HTMLElement>('.sheet-rise input[aria-label="Seek"]')!;
    const s = seek.getBoundingClientRect(), t = (seek.nextElementSibling as HTMLElement).getBoundingClientRect();
    const sheet = document.querySelector<HTMLElement>(".sheet-rise.z-50")!;
    const last = [...sheet.querySelectorAll("button")].pop()!.getBoundingClientRect();
    return JSON.stringify({ lineToTimes: t.top - (s.top + s.height / 2), lastControlBottom: last.bottom, screen: innerHeight });
  }));
  await browser.close();
})();
