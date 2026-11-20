/**
 * Renders the launch screens iOS shows while the home-screen app starts.
 *
 *   npx tsx scripts/build-splash.ts
 *
 * **The launch screen is the app's first screen, empty — not a logo.** That is
 * Apple's own rule for launch screens, and the reason is the one that matters
 * here: a launch screen that looks like the app makes the app seem to be open
 * the instant it is tapped, and the content then fills in where it was always
 * going to be. A logo is a second picture to cut away from, and it reads as
 * waiting. Until Nov 2026 this drew the home-screen icon, centred, and the
 * page held a copy of it over the app for another half second after it was
 * ready; the user didn't like it, and it was the slowest-feeling part of every
 * open.
 *
 * So this draws Home as `app/(app)/loading.tsx` draws it — the same shapes at
 * the same measurements, in the skeleton's colour — over the tab bar exactly
 * as `components/nav.tsx` lays it out, Home lit. Whatever arrives next (the
 * cached page, or the loading skeleton on a cold one) lands on top of it
 * without anything moving. Opened signed out, the sign-in screen replaces it;
 * that is rare enough not to design for.
 *
 * iOS picks a launch image only on an exact match of the media query in
 * app/layout.tsx — CSS width, height and pixel ratio — and shows black for any
 * phone it has no entry for, so every current size is listed rather than a
 * few. Portrait only: the manifest locks orientation. The files are opaque
 * PNGs; a transparent one is drawn on white.
 *
 * iOS reads these once, when the app is added to the home screen. A phone that
 * added it before a change keeps the old launch screen until it is removed and
 * added again.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Home, Library, Search, Upload } from "lucide-react";
import sharp from "sharp";
import { SPLASH_SIZES, splashName } from "../lib/splash";

// The theme's tokens (app/globals.css). The stack's background is surface at
// 95% over bg, which on an opaque image is this.
const BG = "#080d13";
const SURFACE_2 = "#161f2a"; // the skeleton's colour
const BORDER = "#202b37";
const STACK = "#0f151d";
const MUTED = "#97a3b0";
const ACCENT = "#34d399";

const TABS = [
  { label: "Home", icon: Home },
  { label: "Search", icon: Search },
  { label: "Library", icon: Library },
  { label: "Add", icon: Upload },
];

const rect = (x: number, y: number, w: number, h: number, r: number, fill = SURFACE_2) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

/**
 * Home's loading skeleton, in CSS pixels from the top of the page container,
 * as loading.tsx / skeleton.tsx draw it and as the page itself measured at
 * 402px wide: a 48px header then mb-6, the streak line h-14 then mb-7, Pick
 * up where you left off (heading, the 128px resume card, "Also in progress",
 * a strip of 223px cards), then On repeat's heading and three rows of tiles.
 */
function skeleton(width: number): string {
  const x = 16;
  const inner = width - 32;
  let y = 16;
  const out: string[] = [];

  // Header: the account picture, the name in the middle, Shuffle as a round icon.
  out.push(`<circle cx="${x + 16}" cy="${y + 24}" r="16" fill="${SURFACE_2}"/>`);
  out.push(rect(x + inner / 2 - 32, y + 16, 64, 16, 6));
  out.push(`<circle cx="${x + inner - 24}" cy="${y + 24}" r="24" fill="${SURFACE_2}"/>`);
  y += 48 + 24;

  // The streak line.
  out.push(rect(x, y, inner, 56, 16));
  y += 56 + 28;

  const heading = (w: number) => {
    out.push(rect(x, y + 5, 18, 18, 4), rect(x + 26, y + 4, w, 20, 6));
    y += 28 + 12;
  };

  // Pick up where you left off: the resume card, "Also in progress", the strip.
  heading(224);
  out.push(rect(x, y, inner, 128, 16));
  y += 128 + 24;
  out.push(rect(x, y, 112, 20, 6));
  y += 20 + 12;
  for (let cx = x; cx < width; cx += 128 + 12) {
    out.push(rect(cx, y, 128, 128, 12));
    out.push(rect(cx, y + 136, 102, 14, 6), rect(cx, y + 156, 43, 20, 6));
    out.push(rect(cx, y + 180, 64, 12, 6), rect(cx, y + 202, 128, 4, 2), rect(cx, y + 212, 51, 12, 6));
  }
  y += 223 + 8 + 32;

  // On repeat: heading, then three rows of tiles two to a row.
  heading(112);
  const tileW = (inner - 8) / 2;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      out.push(rect(x + col * (tileW + 8), y + row * 64, tileW, 56, 6));
    }
  }
  return out.join("");
}

/** The tab bar: a 1px border, then four 58px tabs of a 22px icon over an 11px label. */
function tabBar(width: number, top: number): string {
  const out: string[] = [rect(0, top, width, 1, 0, BORDER)];
  const tabW = width / TABS.length;
  TABS.forEach(({ label, icon }, i) => {
    const colour = i === 0 ? ACCENT : MUTED;
    const cx = tabW * i + tabW / 2;
    const svg = renderToStaticMarkup(
      createElement(icon, { size: 22, color: colour, strokeWidth: 2 }),
    )
      // Placed by its own x/y, since an inline <svg> nests as a viewport.
      .replace("<svg ", `<svg x="${cx - 11}" y="${top + 9}" `);
    out.push(svg);
    out.push(
      `<text x="${cx}" y="${top + 47}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="11" fill="${colour}">${label}</text>`,
    );
  });
  return out.join("");
}

function screen(w: number, h: number, dpr: number, safeTop: number, safeBottom: number): Buffer {
  const navH = 59;
  const stackTop = h - safeBottom - navH;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * dpr}" height="${h * dpr}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="${BG}"/>` +
      `<g transform="translate(0 ${safeTop})">${skeleton(w)}</g>` +
      // The 32px fade the layout puts above the stack, so content doesn't end
      // on a hard line here either.
      `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BG}" stop-opacity="0"/><stop offset="1" stop-color="${BG}"/></linearGradient></defs>` +
      `<rect y="${stackTop - 32}" width="${w}" height="32" fill="url(#f)"/>` +
      `<rect y="${stackTop}" width="${w}" height="${h - stackTop}" fill="${STACK}"/>` +
      tabBar(w, stackTop) +
      `</svg>`,
  );
}

async function main() {
  const outDir = join(__dirname, "..", "public", "splash");
  mkdirSync(outDir, { recursive: true });

  for (const [w, h, dpr, top, bottom] of SPLASH_SIZES) {
    const png = await sharp(screen(w, h, dpr, top, bottom))
      .removeAlpha()
      .png({ compressionLevel: 9, palette: true })
      .toBuffer();
    writeFileSync(join(outDir, splashName(w, h, dpr)), png);
    console.log(`${splashName(w, h, dpr)}  ${(png.length / 1024).toFixed(0)}KB`);
  }
}

main();
