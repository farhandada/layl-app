import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const BASE = "http://localhost:3001";
  const b = await launchWebKit();
  const ctx = await b.newContext({ ...devices["iPhone 15 Pro"] });
  await ctx.addInitScript({ content: "window.__name = (f) => f; try { localStorage.setItem('layl:discover-swiped', '1') } catch {}" });
  const p = await ctx.newPage();
  await p.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  await p.goto(`${BASE}/discover`);
  await p.waitForSelector("section[data-index] [data-lit]", { timeout: 30_000 });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: "mockups/autoscroll/now.png" });
  await b.close();
})();
