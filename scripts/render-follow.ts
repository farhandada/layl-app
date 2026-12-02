/**
 * Follow-along as a video with its sound, for judging by ear on a phone.
 *
 *   npx tsx scripts/render-follow.ts <surah> <reciter-substring> <from> <to> <outdir>
 *
 * Screen recordings of the Simulator carry no sound, and laying the audio
 * under one afterwards is a guess at the offset. Here the app plays muted at
 * a quarter speed and each picture is stamped with the audio element's own
 * time, read either side of the shot; the frames are then laid end to end
 * at those times and the recording's own audio, cut to the same span, goes
 * under them. A quarter speed makes a shot's ~60ms latency ~15ms of
 * recitation. CSS transitions are slowed to the same quarter (the word
 * patch's glide and fade look as they do on a phone); motion run from
 * script, like the page's glide to the next ayah, plays four times faster.
 *
 * Writes frames/*.png, times.txt (ffconcat) and start.txt into <outdir>;
 * then, with the recording's own audio:
 *
 *   ffmpeg -f concat -safe 0 -i <outdir>/times.txt -ss $(cat <outdir>/start.txt) -to <to> -i <audio> \
 *     -map 0:v -map 1:a -vf "fps=30,format=yuv420p" -c:v libx264 -c:a aac -shortest out.mp4
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { devices } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const [surah, who, fromS, toS, outdir] = process.argv.slice(2);
const from = Number(fromS);
const to = Number(toS);
// RENDER_RATE=0.125 for twice the frames when the Mac is busy.
const RATE = Number(process.env.RENDER_RATE ?? 0.25);

async function main() {
  mkdirSync(path.join(outdir, "frames"), { recursive: true });
  const browser = await launchWebKit();
  const context = await browser.newContext({ ...devices["iPhone 15"], deviceScaleFactor: 2 });
  await context.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  await page.goto(`${BASE}/surah/${surah}`);
  const labels = await page
    .locator('button[aria-label^="Play "]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  const label = labels.find((l) => l.toLowerCase().includes(who.toLowerCase()));
  if (!label) throw new Error(`no row for "${who}": ${labels.join(" | ")}`);
  await page.locator(`button[aria-label="${label}"]`).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector("audio");
    return a && !a.paused && a.currentTime > 0.2;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => { document.querySelector("audio")!.muted = true; });
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.locator("[data-card-focus]").waitFor();
  await page.getByText("Follow along", { exact: true }).tap();
  await page.locator("[data-ayah]").first().waitFor();
  await page.evaluate(() => document.fonts.ready);

  // STILL_AT=<seconds>: one picture at that moment (still.png) instead of a
  // video. Playing, slowed to a crawl, rather than paused, so the player
  // shows what it shows playing.
  if (process.env.STILL_AT) {
    const at = Number(process.env.STILL_AT);
    await page.evaluate(async ([t]) => {
      const a = document.querySelector("audio")!;
      a.pause();
      a.currentTime = t - 0.6;
      await new Promise((r) => a.addEventListener("seeked", r, { once: true }));
      a.playbackRate = 0.0625;
      await a.play();
    }, [at] as const);
    await page.waitForFunction((t) => document.querySelector("audio")!.currentTime >= t, at, { timeout: 30_000, polling: 10 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outdir, "still.png") });
    console.log("still at", await now0(page));
    await browser.close();
    return;
  }

  // CSS transitions and animations run on the wall clock; at a quarter speed
  // they would play four times too fast in the result. Every one running is
  // slowed to the audio's rate. (JS-driven motion, like the scroll glide, is
  // not reached.)
  await page.evaluate((rate) => {
    const slow = () => {
      for (const a of document.getAnimations()) if (a.playbackRate !== rate) a.playbackRate = rate;
      requestAnimationFrame(slow);
    };
    slow();
  }, RATE);

  // A second before the span, so the page has glided to it before frame one.
  await page.evaluate(async ([t, rate]) => {
    const a = document.querySelector("audio")!;
    a.pause();
    a.currentTime = t;
    await new Promise((r) => a.addEventListener("seeked", r, { once: true }));
    a.playbackRate = rate;
    a.defaultPlaybackRate = rate;
    await a.play();
  }, [from - 1, RATE] as const);
  await page.waitForFunction((t) => document.querySelector("audio")!.currentTime >= t, from, { timeout: 30_000, polling: 10 });

  const shots: { file: string; t: number }[] = [];
  const now = () => page.evaluate(() => document.querySelector("audio")!.currentTime);
  for (let i = 0; ; i++) {
    const before = await now();
    if (before >= to) break;
    const file = `frames/${String(i).padStart(5, "0")}.png`;
    await page.screenshot({ path: path.join(outdir, file) });
    const after = await now();
    shots.push({ file, t: (before + after) / 2 });
  }
  await browser.close();

  const lines = ["ffconcat version 1.0"];
  for (let i = 0; i < shots.length; i++) {
    const next = i + 1 < shots.length ? shots[i + 1].t : to;
    lines.push(`file '${shots[i].file}'`, `duration ${Math.max(0.001, next - shots[i].t).toFixed(4)}`);
  }
  lines.push(`file '${shots[shots.length - 1].file}'`);
  writeFileSync(path.join(outdir, "times.txt"), lines.join("\n") + "\n");
  writeFileSync(path.join(outdir, "start.txt"), String(shots[0].t));
  console.log(`${shots.length} frames, ${shots[0].t.toFixed(3)}s to ${to}s, ${(shots.length / (to - shots[0].t)).toFixed(1)} fps of recitation`);
}

async function now0(page: import("playwright").Page) {
  return page.evaluate(() => document.querySelector("audio")!.currentTime);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
