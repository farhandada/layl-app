// The built bar on each tab, for both sign-ins: npx tsx mockups/tab-bar/check-built.ts
import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const browser = await launchWebKit();
  for (const role of ["owner", "tester"]) {
    const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`http://localhost:3000/api/dev/as?role=${role}`);
    for (const [name, path] of [["home", "/"], ["search", "/search"], ["library", "/library"], ["add", role === "owner" ? "/admin" : "/add"], ["discover", "/discover"]]) {
      await page.goto(`http://localhost:3000${path}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2500);
      const nav = page.locator("[data-bottom-stack] nav");
      const b = (await nav.boundingBox())!;
      const info = await nav.evaluate((n) => [...n.querySelectorAll("a")].map((a) => `${a.textContent}:${a.getAttribute("aria-current") ?? "-"}:${Math.round(a.getBoundingClientRect().width)}x${Math.round(a.getBoundingClientRect().height)}`).join(" "));
      console.log(role, name, info);
      await page.screenshot({ path: `${__dirname}/built/${role}-${name}.png`, clip: { x: 0, y: b.y - 6, width: 402, height: b.height + 12 } });
    }
    await ctx.close();
  }
  await browser.close();
})();
