import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const c = await b.newContext({ ...devices["iPhone 15"], recordVideo: { dir: "mockups/autoscroll/video", size: { width: 393 * 2, height: 659 * 2 } } });
  await c.addInitScript({ content: "window.__name = (f) => f; try { localStorage.setItem('layl:discover-swiped', '1'); localStorage.setItem('layl:discover-auto-scroll','0') } catch {}" });
  const p = await c.newPage();
  await p.request.get("http://localhost:3001/api/dev/as?role=owner", { maxRedirects: 0 });
  await p.goto("http://localhost:3001/discover");
  await p.waitForSelector("section[data-index] [data-meaning]"); await p.waitForTimeout(2500);
  await p.evaluate(() => document.querySelectorAll("audio").forEach((a) => (a.muted = true)));
  // Every frame of the thumb, for the curve.
  await p.evaluate(() => { const w = window as any; w.__f = []; const th = document.querySelector(".auto-switch-thumb")!; const f = document.querySelector(".auto-switch-fill")!;
    const t = () => { w.__f.push([performance.now(), new DOMMatrix(getComputedStyle(th).transform).m41, getComputedStyle(th).width, getComputedStyle(f).clipPath]); requestAnimationFrame(t); }; requestAnimationFrame(t); });
  const sw = p.locator("[data-auto-scroll]");
  const box = (await sw.boundingBox())!;
  for (let i = 0; i < 4; i++) {
    await p.mouse.move(box.x + box.width - 25, box.y + box.height / 2);
    await p.mouse.down(); await p.waitForTimeout(260); await p.mouse.up();
    await p.waitForTimeout(1300);
  }
  const f = await p.evaluate(() => (window as any).__f as [number, number, string, string][]);
  const t0 = f[0][0]; const pts = f.filter((x, i) => i === 0 || x[1] !== f[i - 1][1] || x[2] !== f[i - 1][2]);
  console.log(pts.slice(0, 60).map((x) => `${(x[0] - t0).toFixed(0)}ms x=${x[1].toFixed(2)} w=${x[2]}`).join("\n"));
  await c.close(); await b.close();
})();
