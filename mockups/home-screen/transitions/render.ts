// npx tsx mockups/home-screen/transitions/render.ts 1 2 3  →  option-N.mp4, frame by frame
import { webkit } from "playwright";
import { execSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
const dir = `${process.cwd()}/mockups/home-screen/transitions`;
const FPS = 30;
(async () => {
  const b = await webkit.launch();
  for (const opt of process.argv.slice(2)) {
    const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
    p.on("pageerror", (e) => console.log("page error:", e.message));
    await p.goto(`file://${dir}/index.html?opt=${opt}`);
    await p.waitForTimeout(800);
    const total = await p.evaluate(() => (window as unknown as { TOTAL: number }).TOTAL);
    const out = `${dir}/.f${opt}`;
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out);
    const n = Math.round(total * FPS);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => (window as unknown as { draw: (t: number) => void }).draw(t), i / FPS);
      await p.screenshot({ path: `${out}/${String(i).padStart(4, "0")}.png` });
    }
    execSync(`ffmpeg -y -loglevel error -framerate ${FPS} -i ${out}/%04d.png -c:v libx264 -pix_fmt yuv420p -crf 20 -movflags +faststart ${dir}/option-${opt}.mp4`);
    rmSync(out, { recursive: true, force: true });
    await p.close();
    console.log("option", opt, n, "frames");
  }
  await b.close();
})();
