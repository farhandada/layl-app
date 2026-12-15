// Plays on Home with every /api/plays answer held 3s, and records the
// streak line each 200ms: whole minutes must never step back.
import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
const BASE = "http://localhost:3000";
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  await ctx.addInitScript({ content: "window.__name = (f) => f;" });
  const p = await ctx.newPage();
  await p.request.get(`${BASE}/api/dev/as?role=tester`, { maxRedirects: 0 });
  await p.route("**/api/plays", async (r) => { const res = await r.fetch(); await new Promise((s) => setTimeout(s, 3000)); await r.fulfill({ response: res }); });
  await p.goto(`${BASE}/`);
  await p.waitForTimeout(2500);
  for (const name of ["Close"]) await p.getByRole("button", { name }).first().click({ timeout: 1500 }).catch(() => {});
  const play = p.locator('button[aria-label^="Resume"], button[aria-label^="Play "]').first();
  console.log("playing:", await play.getAttribute("aria-label"));
  await play.click();
  const line = p.locator('button[aria-label$="Open streak."] span span').nth(1);
  const seen: string[] = [];
  const end = Date.now() + Number(process.argv[2] ?? 150) * 1000;
  while (Date.now() < end) {
    const t = (await p.locator('button[aria-label$="Open streak."]').innerText()).split("\n").slice(1).join(" ");
    const playing = await p.evaluate(() => { const a = document.querySelector("audio"); return a && !a.paused ? Math.round(a.currentTime) : -1; });
    const s = `${t}`;
    if (seen[seen.length - 1]?.split(" @")[0] !== s) seen.push(`${s} @${playing}`);
    await p.waitForTimeout(200);
  }
  console.log(seen.join("\n"));
  void line;
  await b.close();
})();
