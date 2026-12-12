import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
// Steps the switch's real CSS transitions (Web Animations API) 1/60 s at a
// time and shoots each frame: a true 60fps record of what WebKit draws.
(async () => {
  const out = process.argv[2] === "reduce" ? "mockups/autoscroll/frames-reduced" : "mockups/autoscroll/frames"; require("fs").rmSync(out, { recursive: true, force: true }); require("fs").mkdirSync(out);
  const b = await launchWebKit();
  const c = await b.newContext({ ...devices["iPhone 15"], deviceScaleFactor: 3, reducedMotion: process.argv[2] === "reduce" ? "reduce" : "no-preference" });
  await c.addInitScript({ content: "window.__name = (f) => f; try { localStorage.setItem('layl:discover-swiped', '1'); localStorage.setItem('layl:discover-auto-scroll','0') } catch {}" });
  const p = await c.newPage();
  await p.request.get("http://localhost:3001/api/dev/as?role=owner", { maxRedirects: 0 });
  await p.goto("http://localhost:3001/discover");
  await p.waitForSelector("section[data-index] [data-meaning]"); await p.waitForTimeout(3000);
  await p.evaluate(() => { document.querySelectorAll("audio").forEach((a) => { a.pause(); a.muted = true; }); });
  const sw = p.locator("[data-auto-scroll]");
  const bx = (await sw.boundingBox())!;
  const clip = { x: 0, y: 0, width: 393, height: Math.round(bx.y + bx.height + 8) };
  let n = 0;
  const shoot = () => p.screenshot({ path: `${out}/${String(n++).padStart(4, "0")}.png`, clip });
  const hold = async (frames: number) => { for (let i = 0; i < frames; i++) await shoot(); };
  /** After a state change: freeze its transitions and walk them. */
  const walk = async (ms: number) => {
    await p.evaluate(() => { (window as any).__a = document.getAnimations().filter((a) => (a as any).effect?.target?.closest?.("[data-auto-scroll]")); (window as any).__a.forEach((a: Animation) => a.pause()); });
    for (let t = 0; t <= ms; t += 1000 / 60) {
      await p.evaluate((t) => (window as any).__a.forEach((a: Animation) => (a.currentTime = t)), t);
      await shoot();
    }
    await p.evaluate(() => (window as any).__a.forEach((a: Animation) => a.finish()));
  };
  const x = bx.x + bx.width - 25, y = bx.y + bx.height / 2;
  await hold(20);
  for (let i = 0; i < 2; i++) {
    await p.mouse.move(x, y); await p.mouse.down(); await walk(150); await hold(6);
    await p.mouse.up(); await walk(620); await hold(30);
  }
  console.log(n, "frames");
  await b.close();
})();
