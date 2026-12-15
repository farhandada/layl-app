import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  await p.request.get("http://localhost:3000/api/dev/as?role=tester", { maxRedirects: 0 });
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(2500);
  await p.getByRole("button", { name: "Close" }).first().click({ timeout: 1500 }).catch(() => {});
  await p.waitForTimeout(500);
  await p.screenshot({ path: "mockups/streak-done/built.png", clip: { x: 0, y: 0, width: 393, height: 260 } });
  await b.close();
})();
