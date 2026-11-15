/**
 * Renders the app icon at every size the manifest and iOS ask for.
 *
 *   npx tsx scripts/build-icons.ts
 *
 * `public/icons/icon.svg` is the master and the only thing to edit: a moon
 * rising in a pointed arch over water, on a green tile. It replaced the plain
 * outlined mihrab in Nov 2026, which was drawn here pixel by pixel with no
 * image library — reasonable for one flat stroke, not for a gradient, a disc
 * and three bands. The one-colour version of the same idea, used beside the
 * app's name, is components/mark.tsx; the two are separate drawings, so a
 * change to the shape wants making in both.
 *
 * What the files have to be, because each of these has been got wrong on some
 * project and none of them fails loudly:
 *
 *  - **Full-bleed squares.** iOS and Android apply their own masks. Corners
 *    rounded here show up as a second, slightly different rounding inside the
 *    system's.
 *  - **No alpha channel.** iOS fills a transparent apple-touch-icon with
 *    black, and the icon then reads as a tile with a black border.
 *  - **Everything that matters inside the centred 80% circle**, which is what
 *    a maskable icon is cropped to. The arch's widest point is the base of
 *    its legs at (26, 78) and (74, 78), 36.9 from the centre on a 100 grid —
 *    inside the 40 the mask allows, with the stroke's own half-width to spare
 *    only just: 38.7. Move the arch outward and it gets clipped.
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

async function png(size: number): Promise<Buffer> {
  // Rasterised at the target size rather than scaled down from 512, so the
  // 3.6-unit outline lands on whole pixels at 180 instead of being resampled.
  return sharp(master, { density: (72 * size) / 512 * 4 })
    .resize(size, size)
    .flatten({ background: "#073a2d" })
    .removeAlpha()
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
  writeFileSync(join(root, "app", "favicon.ico"), ico(await png(48), 48));
  console.log("favicon.ico      48x48");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
