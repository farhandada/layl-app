/**
 * Generates the PWA / apple-touch icons.
 *
 * iOS only accepts PNG for apple-touch-icon, and pulling in a rasteriser just
 * for three flat images isn't worth it — so this writes PNGs directly with
 * zlib, and draws the crescent with plain pixel maths.
 *
 *   pnpm exec tsx scripts/make-icons.ts
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// ---------------------------------------------------------------- PNG output

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);

  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA

  const stride = width * 4;
  // Each scanline is prefixed with its filter byte (0 = none).
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------ drawing

const BG: [number, number, number] = [0x09, 0x09, 0x0b];
const FG: [number, number, number] = [0x10, 0xb9, 0x81];

/** Crescent = inside the outer disc, outside an offset inner disc. */
function coverage(x: number, y: number, size: number): number {
  const SAMPLES = 4; // 4x4 supersampling smooths the curve
  let hits = 0;

  for (let sy = 0; sy < SAMPLES; sy++) {
    for (let sx = 0; sx < SAMPLES; sx++) {
      const px = x + (sx + 0.5) / SAMPLES;
      const py = y + (sy + 0.5) / SAMPLES;

      const outerDx = px - size * 0.5;
      const outerDy = py - size * 0.5;
      const inOuter = outerDx ** 2 + outerDy ** 2 <= (size * 0.31) ** 2;

      const innerDx = px - size * 0.605;
      const innerDy = py - size * 0.415;
      const inInner = innerDx ** 2 + innerDy ** 2 <= (size * 0.265) ** 2;

      if (inOuter && !inInner) hits++;
    }
  }

  return hits / (SAMPLES * SAMPLES);
}

function renderIcon(size: number): Buffer {
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = coverage(x, y, size);
      const offset = (y * size + x) * 4;

      // Composite the crescent over the background.
      rgba[offset] = Math.round(BG[0] * (1 - a) + FG[0] * a);
      rgba[offset + 1] = Math.round(BG[1] * (1 - a) + FG[1] * a);
      rgba[offset + 2] = Math.round(BG[2] * (1 - a) + FG[2] * a);
      rgba[offset + 3] = 255;
    }
  }

  return encodePng(size, size, rgba);
}

async function main() {
  const outDir = path.join(process.cwd(), "public", "icons");
  await fs.mkdir(outDir, { recursive: true });

  for (const size of [180, 192, 512]) {
    const file = path.join(outDir, `icon-${size}.png`);
    await fs.writeFile(file, renderIcon(size));
    console.log(`wrote public/icons/icon-${size}.png`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
