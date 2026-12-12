/**
 * Draws Discover's night scenes into public/discover-scenes (lib/clip-scene.ts
 * says which passage gets which). Pictures, not live SVG: a scene is hundreds
 * of stars and a few blurs, and the feed's pager moves a slide under the
 * finger every frame — a picture is one layer to move.
 *
 *   pnpm scenes:build
 *
 * Phone size at 2x (804×1748), WebP lossless. They were q88 (about 12 KB
 * each) and the dark sky came out in blocks: a band of faint upright bars
 * across the top third, seen in the iOS Simulator on Dec 5 2026 once the
 * picture was drawn a little larger. q96 and q100 still had them; lossless
 * and near-lossless had none, at about the same size as each other. 140 to
 * 430 KB a picture, 3.9 MB for all eighteen, fetched once by a phone.
 */
import { mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { webkit } from "playwright";
import sharp from "sharp";
import { SCENES, SCENE_VARIANTS, SKY_LIGHT } from "../lib/clip-scene";
import { buildScenePlaceholders } from "./build-scene-placeholders";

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
      await (v % 2 && !SKY_LIGHT.includes(scene) ? shot.flop() : shot).webp({ lossless: true, effort: 6 }).toFile(webp);
      const kb = statSync(webp).size / 1024;
      total += kb;
      console.log(`${scene}-${v + 1}.webp  ${kb.toFixed(0)} KB`);
    }
  }
  await browser.close();
  console.log(`\n${SCENES.length * SCENE_VARIANTS} pictures, ${(total / 1024).toFixed(1)} MB`);
  // Their small inline copies and the hash on their address, from what was just drawn.
  await buildScenePlaceholders();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
