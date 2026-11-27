/**
 * Renders the 114 surah tiles: a recitation's artwork when it has no cover
 * and its reciter no photo — in the player, the shelves, the queue and on the
 * lock screen.
 *
 *   npx tsx scripts/build-surah-art.ts
 *
 * The surah's name in Arabic, in Amiri (the app's Arabic face) and the app's
 * green on its raised surface, 512px square JPEG; see `main` for the set. The owner's pick (Nov 2026)
 * over the reciter's initials, which said whose voice it was, not what was
 * being recited, and filled the player with "ME".
 *
 * Pre-rendered, not drawn per request, because nothing on the server can draw
 * Arabic: next/og (which draws the initials tile) doesn't join Arabic letters,
 * and the VM's ffmpeg isn't known to carry a shaping font. A browser does it
 * properly, once, here. The files are static and public (proxy.ts) so iOS can
 * fetch them for the lock screen without cookies, like /api/artwork.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { webkit } from "playwright";
import { SURAH_NAMES_ARABIC } from "../lib/surahs";

const EDGE = 512;
const OUT = join(process.cwd(), "public", "surah-art");
// The app's own Amiri, not Google's: the same file the pages draw with
// (app/globals.css), and no network needed to build.
const FONT = readFileSync(join(process.cwd(), "public", "fonts", "amiri-arabic.woff2")).toString("base64");
// --color-surface-2 lifted a little at the top, so the tile isn't flat grey.
const BG = "radial-gradient(120% 90% at 50% 0%, #1c2733, #121a23 70%)";
// A touch softer than --color-accent (#34d399), which glared at 512px.
const INK = "#4fd8a6";
/** Share of the width the widest name takes; every other name is that size. */
const FILL = 0.66;
/**
 * Where the name's middle sits, from the top, in the two sets written.
 *
 * `shelf/` is above the middle, because on the shelves the reciter's face
 * and the play button take the bottom corners (components/track-shelf.tsx)
 * and a centred name sat on them. Everything else gets the name in the
 * middle: for a day (Nov 25-26 2026) the lifted tile was the only one, and
 * in a 48px list tile with nothing under the name it read as a mistake —
 * the owner, of a reciter's Popular: "it's going a little bit up".
 */
const SETS = [
  { dir: "", centre: 0.5 },
  { dir: "shelf", centre: 0.41 },
];

/**
 * Option B of mockups/surah-art, Nov 25 2026 (the owner: "u pick"). Every
 * name was sized to fill the tile on its own until then, so يس shouted, a
 * long name like الإنسان shrank and crowded, and a shelf of them read as
 * six different sizes. Now one size for all 114 — the one the widest fits
 * at — lifted clear of the shelf's badges. B over a surah-coloured glow,
 * a mushaf-style gold frame or a number behind: the tile is drawn at 40px
 * in the mini player and 48px in every list, where a frame or a numeral
 * turns to noise and only the name survives.
 */
/**
 * `small/`, for every place the tile is drawn at list size (40-88px): B of
 * mockups/popular-tile, the owner's pick, Nov 26 2026. At the one size
 * above, a name in a 48px tile is about 9px tall and can't be read. Here
 * each name fills the tile, with a cap so يس and الحج don't shout: at
 * list size being read matters more than a row of them matching, which is
 * the opposite of the trade the big tiles make.
 */
const SMALL = { edge: 256, fill: 0.8, cap: 19 / 48 };

async function main() {
  mkdirSync(join(OUT, "small"), { recursive: true });
  for (const set of SETS) mkdirSync(join(OUT, set.dir), { recursive: true });
  const browser = await webkit.launch();
  const page = await browser.newPage({ viewport: { width: EDGE, height: EDGE }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head>
    <style>
      @font-face{font-family:Amiri;src:url(data:font/woff2;base64,${FONT}) format("woff2");font-display:block;}
      html,body{margin:0;width:100%;height:100%;background:#121a23;}
      body{background:${BG};}
      #n{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
        font-family:Amiri;color:${INK};direction:rtl;white-space:nowrap;line-height:1.6;}
    </style></head><body><span id="n"></span></body></html>`);
  await page.evaluate(() => document.fonts.load("100px Amiri", "الكهف"));

  // The widest name at 100px sets the one size.
  const { widest, width } = await page.evaluate((names) => {
    const el = document.getElementById("n")!;
    el.style.fontSize = "100px";
    let widest = "";
    let width = 0;
    for (const name of names) {
      el.textContent = name;
      const w = el.getBoundingClientRect().width;
      if (w > width) [widest, width] = [name, w];
    }
    return { widest, width };
  }, SURAH_NAMES_ARABIC);
  const size = (100 * EDGE * FILL) / width;
  console.log(`widest name ${widest}: every name at ${size.toFixed(1)}px`);

  for (let i = 0; i < SURAH_NAMES_ARABIC.length; i++) {
    const name = SURAH_NAMES_ARABIC[i];
    await page.setViewportSize({ width: EDGE, height: EDGE });
    await page.evaluate(
      ({ name, size }) => {
        const el = document.getElementById("n")!;
        el.textContent = name;
        el.style.fontSize = `${size}px`;
      },
      { name, size },
    );
    for (const set of SETS) {
      await page.evaluate((top) => {
        document.getElementById("n")!.style.top = `${top * 100}%`;
      }, set.centre);
      await page.screenshot({ path: join(OUT, set.dir, `${i + 1}.jpg`), type: "jpeg", quality: 88 });
    }

    // The small copy: this name fitted to the tile, up to the cap, with its
    // *ink* in the middle. Until Nov 27 2026 it was drawn straight after the
    // shelf set and kept that set's 41%, so every list tile in the app had
    // its name above the middle (the owner, of Al-Kahf's: "it's not
    // centered in the picture"). Centring the line box isn't enough at this
    // size either: a name that is all ascenders (الكهف) sits high in its
    // line and one with a deep tail low, so the shift is measured per name.
    await page.setViewportSize({ width: SMALL.edge, height: SMALL.edge });
    await page.evaluate(
      ({ fill, cap, edge }) => {
        const el = document.getElementById("n")!;
        el.style.top = "50%";
        el.style.fontSize = "100px";
        const fitted = (100 * edge * fill) / el.getBoundingClientRect().width;
        const px = Math.min(cap * edge, fitted);
        el.style.fontSize = `${px}px`;
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = `${px}px Amiri`;
        ctx.direction = "rtl";
        ctx.textAlign = "left";
        const m = ctx.measureText(el.textContent!);
        // Both middles from the baseline, down positive: the line's is the
        // font's own, the ink's is this name's. Sideways the same, from the
        // left edge: a final ن or ر overhangs its advance.
        const down = (m.fontBoundingBoxDescent - m.fontBoundingBoxAscent) / 2 - (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
        const across = m.width / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
        el.style.transform = `translate(calc(-50% + ${across}px), calc(-50% + ${down}px))`;
      },
      SMALL,
    );
    await page.screenshot({ path: join(OUT, "small", `${i + 1}.jpg`), type: "jpeg", quality: 88 });
    await page.evaluate(() => {
      document.getElementById("n")!.style.transform = "";
    });
  }
  await browser.close();
  console.log(`wrote ${SURAH_NAMES_ARABIC.length} tiles, centred, lifted and small, to public/surah-art`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
