// "Keep listening": the moon becomes the full player's play button (the
// owner's pick, Dec 29 2026). Stills only, posed on the real screens.
// RID=<reciter with a photo> npx tsx mockups/streak-ending/shoot.ts
import { launchWebKit } from "../../scripts/webkit-ready";
import type { Page } from "playwright";
const D = "mockups/streak-ending/";
const TOP = 59; // the island's safe area, which Playwright has none of
// The desktop scrollbar takes 10px a phone doesn't lose, and put the landing 5px off.
const clean = async (p: Page) => {
  await p.addStyleTag({ content: "::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}" });
  await p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
  await p.waitForTimeout(300);
};
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");
  await p.goto(`http://localhost:3000/reciter/${process.env.RID}`);
  await p.waitForTimeout(2500);
  await clean(p);
  await p.locator("[id^='track-'] button").first().click({ timeout: 8000 });
  await p.waitForSelector("[aria-label='Open now playing']", { timeout: 8000 });
  await p.waitForTimeout(1500);
  await p.locator("[aria-label='Open now playing']").first().click();
  await p.waitForTimeout(2000);
  await clean(p);
  await p.evaluate((top) => {
    const s = document.querySelector<HTMLElement>(".sheet-rise")!;
    s.style.paddingTop = top + "px";
  }, TOP);
  await p.waitForTimeout(300);
  const main = p.locator("button.h-16.w-16");
  const btn = (await main.boundingBox())!;
  const title = (await p.locator(".sheet-rise h2 span").first().textContent())!;
  console.log("button", JSON.stringify(btn), title);
  const player = (await p.screenshot({ path: D + "raw-player.png" })).toString("base64");
  await main.evaluate((e) => { (e as HTMLElement).style.visibility = "hidden"; });
  const noButton = (await p.screenshot()).toString("base64");
  // Only the picture and the header: what is there while the moon passes.
  await p.evaluate(() => {
    const h = document.querySelector(".sheet-rise h2")!;
    const scroller = h.closest(".overflow-y-auto")!;
    [...scroller.children].slice(1).forEach((e) => { (e as HTMLElement).style.visibility = "hidden"; });
  });
  const artOnly = (await p.screenshot()).toString("base64");

  // f.day is the phase the moon has reached: it waxes to full as it falls.
  const frames = [
    { n: 1, day: 5, out: 0, sink: 0, fly: 0, show: 0, icon: 0, img: artOnly },
    { n: 2, day: 5, out: 0.75, sink: 0.4, fly: 0.1, show: 0, icon: 0, img: artOnly },
    { n: 3, day: 10, out: 1, sink: 1, fly: 0.6, show: 0.45, icon: 0, img: artOnly },
    { n: 4, day: 14, out: 1, sink: 1, fly: 1, show: 1, icon: 0.4, img: noButton },
    { n: 5, day: 14, out: 1, sink: 1, fly: 1, show: 1, icon: 1, img: player },
  ];
  const shots = await Promise.all(frames.map(async (f) => {
    const q = await ctx.newPage();
    await q.goto(`http://localhost:3000/?streak-demo=${f.day}`);
    await q.waitForSelector(".streak-moment");
    await q.waitForTimeout(7500);
    await clean(q);
    await q.evaluate(({ f, btn, title }) => {
      const root = document.querySelector<HTMLElement>(".streak-moment")!;
      const kids = [...root.children] as HTMLElement[];
      const moon = kids.find((k) => k.style.width === "0px")!;
      const week = kids.find((k) => k.classList.contains("streak-week-in"))!;
      const water = kids[kids.indexOf(week) - 1], count = kids[kids.indexOf(moon) - 1], foot = kids[kids.length - 1];
      const rest = kids.filter((k) => ![moon, week, water, count, foot].includes(k));
      for (const k of [root, week, count, foot]) k.style.animation = "none";
      const line = foot.querySelector("p.truncate");
      if (line) line.textContent = `${title} · still playing`;
      count.style.opacity = String(1 - f.out); count.style.transform = `translateY(${-14 * f.out}px)`;
      foot.style.opacity = String(Math.max(0, 1 - f.out * 1.35)); foot.style.transform = `translateY(${f.sink * 390}px)`;
      // The week is on the water, so it goes down with it.
      week.style.opacity = String(1 - f.out); week.style.transform = `translateY(${f.sink * 390}px)`;
      water.style.transform = `translateY(${f.sink * 390}px)`;
      const img = document.createElement("img");
      img.src = "data:image/png;base64," + f.img;
      Object.assign(img.style, { position: "absolute", inset: "0", width: "393px", height: "852px", maxWidth: "none", opacity: String(f.show), transform: `translateY(${(1 - f.show) * 22}px)` });
      root.insertBefore(img, moon);
      for (const k of rest) k.style.opacity = String(Number(k.style.opacity || "1") * (1 - f.show));
      const { top: y0, left: x0 } = moon.getBoundingClientRect();
      const box = moon.querySelector("svg")!.getBoundingClientRect().width;
      const start = 172 * 0.8, size = start + (btn.width - start) * f.fly;
      const cx = btn.x + btn.width / 2, cy = btn.y + btn.height / 2;
      moon.style.transform = `translate(${(cx - x0) * f.fly}px, ${(cy - y0) * f.fly}px) scale(${size / (box * 0.8)})`;
      moon.style.visibility = f.icon === 1 ? "hidden" : "visible";
      if (f.icon > 0 && f.icon < 1) {
        const d = document.createElement("div");
        Object.assign(d.style, { position: "absolute", left: btn.x + "px", top: btn.y + "px", width: "64px", height: "64px", borderRadius: "50%", background: `rgba(244,244,244,${f.icon})`, display: "flex", alignItems: "center", justifyContent: "center" });
        d.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="#080d13" style="opacity:.55"><rect x="5" y="3" width="5" height="18" rx="1"/><rect x="14" y="3" width="5" height="18" rx="1"/></svg>`;
        root.appendChild(d);
      }
    }, { f, btn, title });
    await q.waitForTimeout(500);
    return (await q.screenshot({ path: `${D}f${f.n}.png` })).toString("base64");
  }));
  const cap = ["You tap", "The water sinks", "The moon falls, filling", "It lands as Pause", "You're listening"];
  const cells = shots.map((s, i) => `<figure><div class="ph"><img src="data:image/png;base64,${s}"><b class="cl">9:41</b><i></i></div><figcaption><b>${i + 1}</b>${cap[i]}</figcaption></figure>`).join("");
  const q = await b.newPage({ viewport: { width: 2061, height: 950 }, deviceScaleFactor: 1.5 });
  await q.setContent(`<style>body{margin:0;background:#22262c;font-family:-apple-system,system-ui;color:#fff;display:flex;gap:14px;padding:20px}figure{margin:0;flex:none}.ph{position:relative;width:393px;height:852px;border-radius:52px;overflow:hidden}.ph img{width:393px;display:block}.ph i{position:absolute;top:11px;left:50%;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000}.cl{position:absolute;top:18px;left:52px;font-size:17px}figcaption{padding:16px 6px;font-size:22px}figcaption b{color:#34d399;margin-right:10px}</style>${cells}`);
  await q.waitForTimeout(400);
  await q.screenshot({ path: "layl-streak-ending.png" });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
