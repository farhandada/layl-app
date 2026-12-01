import { devices, type Page } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
const OUT = "mockups/follow-sizes";
async function open(p: Page, surah: number, name: string) {
  await p.goto(`http://localhost:3000/surah/${surah}`);
  const ayat = p.waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()));
  await p.locator(`button[aria-label^="Play ${name}"]`).first().tap();
  const body = await (await ayat).json();
  await p.waitForTimeout(2000);
  await p.evaluate(() => { const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!; a.muted = true; });
  await p.locator('button[aria-label="Open now playing"]').tap();
  await p.getByText("Follow along", { exact: true }).tap();
  await p.locator("[data-ayah]").first().waitFor();
  await p.evaluate(() => document.fonts.ready);
  return body.ayat as { ayah: number; startSeconds: number }[];
}
async function shot(p: Page, at: number, size: number, file: string, perAyah?: { ayah: number; size: number }) {
  await p.evaluate(({ size, perAyah }) => {
    const sheet = document.querySelector<HTMLElement>("[data-ayah]")!.closest<HTMLElement>(".fixed")!;
    sheet.style.setProperty("--ar", size + "px");
    document.querySelectorAll<HTMLElement>("[data-ayah] span[lang=ar]").forEach((e) => (e.style.fontSize = ""));
    if (perAyah) document.querySelector<HTMLElement>(`[data-ayah="${perAyah.ayah}"] span[lang=ar]`)!.style.fontSize = perAyah.size + "px";
  }, { size, perAyah });
  await p.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.play());
  await p.evaluate((t) => { document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.currentTime = t; }, Math.max(0, at - 40));
  await p.waitForTimeout(1500);
  await p.evaluate((t) => { document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.currentTime = t; }, at);
  await p.waitForTimeout(2200);
  await p.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.pause());
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/${file}.png` });
}
(async () => {
  const b = await launchWebKit({ headless: true });
  const c = await b.newContext({ ...devices["iPhone 15"], viewport: { width: 402, height: 786 }, deviceScaleFactor: 2 });
  await c.addInitScript({ content: "window.__name = (f) => f;" });
  const p = await c.newPage();
  await p.request.get("http://localhost:3000/api/dev/as?role=owner", { maxRedirects: 0 });
  let ayat = await open(p, 33, "Mishary");
  const a53 = ayat.find((a) => a.ayah === 53)!.startSeconds + 1.5;
  await shot(p, a53, 28, "long-now");
  await shot(p, a53, 24, "long-1");
  await shot(p, a53, 22, "long-2");
  await shot(p, a53, 28, "long-3", { ayah: 53, size: 22 });
  ayat = await open(p, 55, "Maher");
  const a13 = ayat.find((a) => a.ayah === 13)!.startSeconds + 0.8;
  await shot(p, a13, 28, "short-now");
  await shot(p, a13, 24, "short-1");
  await shot(p, a13, 36, "short-2");
  await shot(p, a13, 28, "short-3");
  await b.close();
})().catch((e) => { console.log("ERR", String(e).slice(0, 500)); process.exit(1); });
