/**
 * Renders the launch screens iOS shows while the home-screen app starts.
 *
 *   npx tsx scripts/build-splash.ts
 *
 * Without these, a home-screen web app opens on plain black for however long
 * the first paint takes — seconds, on a cold start after the phone has
 * dropped the app. Spotify, and every native app, cover that with their mark
 * on their own background, and this does the same: the home-screen icon
 * itself on the app's near-black, so the tap goes icon → mark →
 * app with no black gap between.
 *
 * iOS picks a launch image only on an exact match of the media query below —
 * CSS width, height and pixel ratio — and shows black for any phone it has no
 * entry for, so every current size is listed rather than a few. Portrait only:
 * the manifest locks orientation. The files are opaque PNGs; a transparent
 * one is drawn on white.
 *
 * iOS reads these once, when the app is added to the home screen. A phone that
 * added it before this existed keeps opening on black until it is removed and
 * added again.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { SPLASH_SIZES, splashName } from "../lib/splash";

const BACKGROUND = "#09090b";
const ACCENT = "#10b981";
/** The mark's width as a share of the screen's — about Spotify's proportion. */
const MARK_SHARE = 0.3;

/**
 * The official icon (public/icons/icon.svg), with the rounded corners iOS gives
 * it on the home screen, so the launch screen is the icon that was tapped.
 */
const ICON_SVG = (size: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
      `<defs><clipPath id="r"><rect width="100" height="100" rx="22.5"/></clipPath></defs>` +
      `<g clip-path="url(#r)"><rect width="100" height="100" fill="${BACKGROUND}"/>` +
      `<circle cx="50" cy="48" r="22" fill="${ACCENT}"/>` +
      `<rect y="58" width="100" height="42" fill="#0a4d38"/>` +
      `<rect y="70" width="100" height="30" fill="#0c6e50"/>` +
      `<rect y="82" width="100" height="18" fill="#0e9468"/></g>` +
      // The icon's own background is the screen's, so without an edge the tile
      // vanishes and the rounded bottom of the water reads as a bowl.
      `<rect x="0.6" y="0.6" width="98.8" height="98.8" rx="22" fill="none" stroke="#3f3f46" stroke-width="1.2"/></svg>`,
  );

async function main() {
  const outDir = join(__dirname, "..", "public", "splash");
  mkdirSync(outDir, { recursive: true });

  for (const [w, h, dpr] of SPLASH_SIZES) {
    const width = w * dpr;
    const height = h * dpr;
    const mark = Math.round(width * MARK_SHARE);
    const png = await sharp({
      create: { width, height, channels: 3, background: BACKGROUND },
    })
      .composite([
        {
          input: await sharp(ICON_SVG(mark)).png().toBuffer(),
          left: Math.round((width - mark) / 2),
          // A touch above centre, where the eye lands and where iOS's own
          // launch screens sit their marks.
          top: Math.round(height * 0.46 - mark / 2),
        },
      ])
      .removeAlpha()
      .png({ compressionLevel: 9 })
      .toBuffer();
    writeFileSync(join(outDir, splashName(w, h, dpr)), png);
    console.log(`${splashName(w, h, dpr)}  ${(png.length / 1024).toFixed(0)}KB`);
  }
}

main();
