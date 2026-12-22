// Films the profile's opening frame by frame (seek), so the clip is exact: node mockups/friends/film.mjs five
import { mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = "/Users/farhandada/work/quran-app/mockups/friends/", f = process.argv[2] ?? "five", tmp = `${dir}frames-${f}/`;
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
await p.goto(`file://${dir}screen.html?f=${f}`); await p.waitForTimeout(500);
const FPS = 60, MS = 2600;
for (let i = 0; i <= MS / 1000 * FPS; i++) { await p.evaluate((t) => window.seek(t), i * 1000 / FPS); await p.screenshot({ path: `${tmp}${String(i).padStart(4, "0")}.png` }); }
await b.close();
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${tmp}%04d.png`, "-vf", "tpad=stop_mode=clone:stop_duration=1.2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", `${dir}open-${f}.mp4`]);
rmSync(tmp, { recursive: true, force: true });
