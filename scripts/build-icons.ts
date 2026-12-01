/**
 * Renders the app icon at every size the manifest and iOS ask for.
 *
 *   npx tsx scripts/build-icons.ts
 *
 * `public/icons/icon.svg` is the master, written by scripts/build-icon-svg.ts:
 * since Nov 30 2026, a pale full moon alone on the night sky (Nov 25 to 30 it
 * had لَيْل written in it). Before that it
 * was a pale, cratered moon setting into three swells of water on near-black
 * (flat green until Nov 2026, and taken for a sun). That one replaced
 * the outlined mihrab in Nov 2026, which was drawn here pixel by pixel with no
 * image library — reasonable for one flat stroke, less so for anything else.
 * The one-colour version beside the app's name is components/mark.tsx; the
 * two are separate drawings, so a change to the idea wants making in both.
 *
 * What the files have to be. Each of these has been got wrong, here or
 * elsewhere, and only one of them fails loudly:
 *
 *  - **Full-bleed squares.** iOS and Android apply their own masks. Corners
 *    rounded here show up as a second, slightly different rounding inside the
 *    system's.
 *  - **No alpha channel on the PNGs.** iOS fills a transparent
 *    apple-touch-icon with black, and the icon reads as a tile with a border.
 *  - **Alpha on the favicon.** The opposite rule, and the loud one: Next's
 *    build decodes app/favicon.ico and refuses a PNG inside it that is not
 *    RGBA — "Format error decoding Ico: The PNG is not in RGBA format!". The
 *    first version of this script wrote all four files the same way, and the
 *    image build failed on it with a search fix riding in the same push.
 *  - **Everything that matters inside the centred 80% circle**, which is what
 *    a maskable icon is cropped to. The moon is r33 at the centre, against the
 *    40 the mask allows; only sky lies outside it.
 *
 * The favicon is the same render at 48px, wrapped as a single-image .ico —
 * the format has allowed a PNG inside it since Vista, and every browser this
 * app meets reads it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const root = join(__dirname, "..");
const master = readFileSync(join(root, "public", "icons", "icon.svg"));

async function png(size: number, alpha = false): Promise<Buffer> {
  // Rasterised at the target size rather than scaled down from 512, so the
  // 3.6-unit outline lands on whole pixels at 180 instead of being resampled.
  const image = sharp(master, { density: ((72 * size) / 512) * 4 })
    .resize(size, size)
    .flatten({ background: "#09090b" });
  return (alpha ? image.ensureAlpha() : image.removeAlpha())
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function ico(image: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(size, 6);
  header.writeUInt8(size, 7);
  header.writeUInt8(0, 8); // no palette
  header.writeUInt8(0, 9);
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(image.length, 14);
  header.writeUInt32LE(22, 18); // offset of the image data
  return Buffer.concat([header, image]);
}

async function main() {
  for (const size of [180, 192, 512]) {
    const out = join(root, "public", "icons", `icon-${size}.png`);
    writeFileSync(out, await png(size));
    const meta = await sharp(out).metadata();
    console.log(`icon-${size}.png  ${meta.width}x${meta.height}  channels ${meta.channels}  alpha ${meta.hasAlpha}`);
  }
  const fav = await png(48, true);
  writeFileSync(join(root, "app", "favicon.ico"), ico(fav, 48));
  const favMeta = await sharp(fav).metadata();
  console.log(`favicon.ico      48x48  channels ${favMeta.channels}  alpha ${favMeta.hasAlpha}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
