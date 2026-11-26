/**
 * Writes public/icons/icon.svg, the master that scripts/build-icons.ts and
 * scripts/build-splash.ts render from.
 *
 *   npx tsx scripts/build-icon-svg.ts && npx tsx scripts/build-icons.ts && npx tsx scripts/build-splash.ts
 *
 * Since Nov 25 2026 the icon is لَيْل written in the moon, on the night-blue
 * sky (D of mockups/app-icon, the owner's pick over eleven others in three
 * rounds; they weighed a plain crescent against it for non-Arabic readers and
 * chose this: it reads as a moon to anyone, and as the name to those who read
 * it). It was a cratered moon setting into three green swells on black.
 *
 * Why the word is a picture inside the SVG and not <text>: build-icons renders
 * with sharp, whose librsvg has no Amiri and no Arabic shaping worth trusting,
 * and nothing here turns glyphs into outlines (no fontTools, no opentype). So
 * WebKit, which shapes Arabic properly, draws the word alone in Amiri on a
 * transparent page at the icon's own coordinates, and that image is laid over
 * the vector moon. 1024px across covers every size rendered from it (512 at
 * most); the moon and sky stay vector.
 *
 * Maskable: the moon is r33 at the centre, inside the 40 a mask keeps.
 */
import { webkit } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const AMIRI = readFileSync(join(root, "public", "fonts", "amiri-arabic.woff2")).toString("base64");
const WORD = `<text x="50" y="62" text-anchor="middle" font-family="Amiri" font-size="34" fill="#0b1838">لَيْل</text>`;

(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<html><head><style>@font-face{font-family:Amiri;src:url(data:font/woff2;base64,${AMIRI}) format('woff2')}html,body{margin:0;background:transparent}</style></head><body><svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100">${WORD}</svg></body></html>`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(200);
  const ok = await p.evaluate(() => document.fonts.check("34px Amiri", "لَيْل"));
  if (!ok) throw new Error("Amiri did not load; the word would be drawn in a fallback font");
  const word = (await p.screenshot({ omitBackground: true })).toString("base64");
  await b.close();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="512" height="512" viewBox="0 0 100 100">
  <!-- Written by scripts/build-icon-svg.ts; edit that, not this. -->
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1230"/><stop offset="1" stop-color="#1d2f68"/></linearGradient>
    <radialGradient id="moon" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#f4fbf7"/><stop offset="1" stop-color="#b4dcc8"/></radialGradient>
  </defs>
  <rect width="100" height="100" fill="url(#sky)"/>
  <circle cx="50" cy="50" r="33" fill="url(#moon)"/>
  <image x="0" y="0" width="100" height="100" xlink:href="data:image/png;base64,${word}" href="data:image/png;base64,${word}"/>
</svg>
`;
  writeFileSync(join(root, "public", "icons", "icon.svg"), svg);
  console.log(`wrote public/icons/icon.svg (${Math.round(svg.length / 1024)} KB)`);
})();
