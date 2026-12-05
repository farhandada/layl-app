/**
 * Draws Discover's night scenes into public/discover-scenes (lib/clip-scene.ts
 * says which passage gets which). Pictures, not live SVG: a scene is hundreds
 * of stars and a few blurs, and the feed's pager moves a slide under the
 * finger every frame — a picture is one layer to move.
 *
 *   pnpm scenes:build
 *
 * Phone size at 2x (804×1748), WebP q88: dark gradients band below that.
 */
import { mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { webkit } from "playwright";
import sharp from "sharp";
import { SCENES, SCENE_VARIANTS, SKY_LIGHT } from "../lib/clip-scene";

/** One seed per picture of a scene; any two give different stars and ridgelines. */
const SEEDS = [3, 11];

(async () => {
  const out = path.join(process.cwd(), "public", "discover-scenes");
  mkdirSync(out, { recursive: true });
  const draw = readFileSync(path.join(process.cwd(), "scripts", "discover-scenes-draw.js"), "utf8");
  const browser = await webkit.launch();
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:#070b14}.scene{position:fixed;inset:0;width:100%;height:100%}</style><body></body>`,
  );
  await page.addScriptTag({ content: draw });
  let total = 0;
  for (const scene of SCENES) {
    for (let v = 0; v < SCENE_VARIANTS; v++) {
      await page.evaluate(([name, seed]) => (window as unknown as { drawScene: (n: string, s: number) => void }).drawScene(name as string, seed as number), [scene, SEEDS[v]] as const);
      await page.waitForTimeout(150);
      const webp = path.join(out, `${scene}-${v + 1}.webp`);
      // The second picture is mirrored as well as reseeded: the dune and
      // the light change sides, which reads as another place. Not where
      // a moon or star would land on the tabs.
      const shot = sharp(await page.screenshot());
      await (v % 2 && !SKY_LIGHT.includes(scene) ? shot.flop() : shot).webp({ quality: 88, effort: 6 }).toFile(webp);
      const kb = statSync(webp).size / 1024;
      total += kb;
      console.log(`${scene}-${v + 1}.webp  ${kb.toFixed(0)} KB`);
    }
  }
  await browser.close();
  console.log(`\n${SCENES.length * SCENE_VARIANTS} pictures, ${(total / 1024).toFixed(1)} MB`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
