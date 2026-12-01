// npx tsx mockups/home-screen/imessage/still.ts  →  the still card alone (1080 x 1350) and in a thread
import { webkit } from "playwright";
const dir = `${process.cwd()}/mockups/home-screen/imessage`;
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 400, height: 500 }, deviceScaleFactor: 2.7 });
  p.on("pageerror", (e) => console.log("page error:", e.message));
  await p.goto(`file://${dir}/card.html`);
  await p.evaluate(() => (window as unknown as { still: () => void }).still());
  await p.waitForTimeout(700);
  const clipped = await p.evaluate(() =>
    [...document.querySelectorAll(".lab span, .top b, .foot")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > 400).map((e) => e.textContent),
  );
  const low = await p.evaluate(() => Math.max(...[...document.querySelectorAll(".cell")].map((e) => e.getBoundingClientRect().bottom)));
  console.log("clipped:", clipped.join(" | ") || "none", "· grid ends at", Math.round(low), "of 500");
  await p.screenshot({ path: `${dir}/layl-add-to-home-screen.png` });
  const t = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3 });
  await t.goto(`file://${dir}/thread.html?k=png`);
  await t.waitForTimeout(700);
  await t.screenshot({ path: `${dir}/thread-2-still.png` });
  await b.close();
})();
