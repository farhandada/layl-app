/**
 * Draws the app icon at every size the manifest and iOS ask for.
 *
 * The mark is a mihrab — the niche a reciter stands in — as a single open
 * arch. One shape, because the icon is read at ~40px on a home screen where
 * interior detail turns to mush, and an outline reads as a doorway where a
 * solid fill of the same silhouette reads as a headstone.
 *
 * Written as a generator rather than as checked-in binaries so the geometry is
 * reviewable and the sizes cannot drift apart. Run it with:
 *
 *   npx tsx scripts/build-icons.ts
 *
 * No image library: rasterising an arch is a point-in-shape test, and adding a
 * native dependency to this repo to avoid forty lines of arithmetic is a worse
 * trade than the forty lines.
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ACCENT = [0x10, 0xb9, 0x81]; // --color-accent
const BG = [0x09, 0x09, 0x0b]; // --color-bg

/**
 * Geometry in a unit square, y downward.
 *
 * A two-centred pointed arch, not a semicircular one. The first cut of this
 * icon used a round cap and read as a lowercase "n" — at icon size a round top
 * on two straight legs is a letterform before it is a building. The point is
 * what makes it architecture, and mihrabs are pointed in any case.
 *
 * The arch is struck from two centres inset from the springing line by D: the
 * right-hand curve is drawn from the left centre and vice versa, which is what
 * puts an apex where they cross. The inner curve shares those centres with a
 * radius shorter by T, so the stroke stays an even thickness the whole way
 * round instead of pinching at the point.
 *
 * Sized so the whole mark sits inside the circle a maskable icon is cropped
 * to — 80% of the width, so radius 0.4 from the centre. The bottom corners of
 * the legs are the extreme at 0.362 and the apex is 0.30, so both clear it.
 * The crescent this replaces ran to the very edges while the manifest claimed
 * `maskable`, so Android would have cropped it.
 */
const CX = 0.5;
const CY = 0.5; // springing line, where the curves meet the legs
const R = 0.23; // half the span
const D = 0.0807; // how far the two centres sit inside the springing points
const RA = R + D; // radius of the outer curve
const T = 0.075; // stroke
const BASE = 0.78; // where the legs are cut off

function inArch(x: number, y: number, radius: number): boolean {
  if (y >= CY) return y <= BASE && Math.abs(x - CX) <= radius - D;
  // Above the springing line, inside means inside both curves at once.
  return (
    Math.hypot(x - (CX - D), y - CY) <= radius &&
    Math.hypot(x - (CX + D), y - CY) <= radius
  );
}

/** Coverage of one pixel, supersampled — the arch is all curves and diagonals. */
function coverage(px: number, py: number, size: number, samples = 8): number {
  let hits = 0;
  for (let sy = 0; sy < samples; sy++) {
    for (let sx = 0; sx < samples; sx++) {
      const x = (px + (sx + 0.5) / samples) / size;
      const y = (py + (sy + 0.5) / samples) / size;
      if (inArch(x, y, RA) && !inArch(x, y, RA - T)) hits++;
    }
  }
  return hits / (samples * samples);
}

const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return (buf: Buffer): number => {
    let c = -1;
    for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
})();

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(body));
  return Buffer.concat([len, body, crc]);
}

/**
 * RGBA rather than RGB, though every pixel here is opaque: Next decodes
 * app/favicon.ico during the build and its .ico reader refuses anything else,
 * failing the whole build with "The PNG is not in RGBA format". The arch is
 * composited onto the background here instead of being left transparent, so
 * the alpha channel is a constant 255 and costs one byte a pixel.
 */
function png(size: number): Buffer {
  // One filter byte per scanline (0 = none) then RGBA quads.
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const a = coverage(x, y, size);
      const at = row + 1 + x * 4;
      for (let c = 0; c < 3; c++) {
        raw[at + c] = Math.round(BG[c] * (1 - a) + ACCENT[c] * a);
      }
      raw[at + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // truecolour with alpha
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * 180 for iOS, which reads only that one when you Add to Home Screen; 192 and
 * 512 for the manifest. Extra sizes can be asked for on the command line, which
 * is how the mark gets checked at the size it is actually used at — a home
 * screen draws it around 40px, and detail that survives at 512 need not.
 */
/**
 * A .ico holding PNGs rather than the old bitmap format, which every browser
 * still in use has accepted since Vista. It is a directory of images, so the
 * whole file is a header, one 16-byte entry per size, and the PNGs appended.
 */
function ico(entries: { size: number; bytes: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dir: Buffer[] = [];
  for (const { size, bytes } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size; // 256 would be written as 0, and nothing here is that big
    entry[1] = size;
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(bytes.length, 8);
    entry.writeUInt32LE(offset, 12);
    dir.push(entry);
    offset += bytes.length;
  }

  return Buffer.concat([header, ...dir, ...entries.map((e) => e.bytes)]);
}

const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0);
const root = process.cwd();
for (const size of sizes.length ? sizes : [180, 192, 512]) {
  const file = join(root, "public", "icons", `icon-${size}.png`);
  const bytes = png(size);
  writeFileSync(file, bytes);
  console.log(`${file}  ${bytes.length} bytes`);
}

// Only when building the real set — an ad-hoc size on the command line is for
// looking at, not for shipping.
if (!sizes.length) {
  const favicon = join(root, "app", "favicon.ico");
  const bytes = ico([16, 32, 48].map((size) => ({ size, bytes: png(size) })));
  writeFileSync(favicon, bytes);
  console.log(`${favicon}  ${bytes.length} bytes`);
}
