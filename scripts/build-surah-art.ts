/**
 * Renders the 114 surah tiles: a recitation's artwork when it has no cover
 * and its reciter no photo — in the player, the shelves, the queue and on the
 * lock screen.
 *
 *   npx tsx scripts/build-surah-art.ts
 *
 * The surah's name in Arabic, in Amiri (the app's Arabic face) and the app's
 * green on its raised surface, 512px square JPEG. The owner's pick (Nov 2026)
 * over the reciter's initials, which said whose voice it was, not what was
 * being recited, and filled the player with "ME".
 *
 * Pre-rendered, not drawn per request, because nothing on the server can draw
 * Arabic: next/og (which draws the initials tile) doesn't join Arabic letters,
 * and the VM's ffmpeg isn't known to carry a shaping font. A browser does it
 * properly, once, here. The files are static and public (proxy.ts) so iOS can
 * fetch them for the lock screen without cookies, like /api/artwork.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { webkit } from "playwright";
import { SURAH_NAMES_ARABIC } from "../lib/surahs";

const EDGE = 512;
const OUT = join(process.cwd(), "public", "surah-art");
// --color-surface-2 and --color-accent in app/globals.css.
const BG = "#161f2a";
const INK = "#34d399";

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await webkit.launch();
  const page = await browser.newPage({ viewport: { width: EDGE, height: EDGE }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head>
    <link href="https://fonts.googleapis.com/css2?family=Amiri&display=block" rel="stylesheet">
    <style>
      html,body{margin:0;width:${EDGE}px;height:${EDGE}px;background:${BG};}
      #t{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;}
      #n{font-family:Amiri;color:${INK};direction:rtl;white-space:nowrap;line-height:1.6;}
    </style></head><body><div id="t"><span id="n"></span></div></body></html>`);
  await page.evaluate(() => document.fonts.load("120px Amiri", "الكهف"));

  for (let i = 0; i < SURAH_NAMES_ARABIC.length; i++) {
    const name = SURAH_NAMES_ARABIC[i];
    // As large as fits in 76% of the width, capped so a three-letter name
    // (يس, طه) doesn't fill the tile edge to edge.
    await page.evaluate(
      ({ name, edge }) => {
        const el = document.getElementById("n")!;
        el.textContent = name;
        let size = Math.round(edge * 0.34);
        el.style.fontSize = `${size}px`;
        while (el.getBoundingClientRect().width > edge * 0.76 && size > 20) {
          size -= 2;
          el.style.fontSize = `${size}px`;
        }
      },
      { name, edge: EDGE },
    );
    await page.screenshot({ path: join(OUT, `${i + 1}.jpg`), type: "jpeg", quality: 88 });
  }
  await browser.close();
  console.log(`wrote ${SURAH_NAMES_ARABIC.length} tiles to public/surah-art`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
