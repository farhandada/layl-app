/**
 * Renders the launch screens iOS shows while the home-screen app starts.
 *
 *   npx tsx scripts/build-splash.ts
 *
 * **Since Nov 22 2026 it is the logo**: the app's icon, LAYL beneath it, on
 * the app's own background. The owner asked for "some type of logo screen"
 * when a new tester opens the app, having seen it start on a grey copy of
 * Home that read as a loading screen. What made the earlier logo feel slow
 * (below) was the page holding a copy of it over the app after it was ready;
 * this is only the image iOS shows while the app starts, and nothing in the
 * page repeats it, so it costs no time. The skeleton drawing is in git
 * history (before commit "Launch screen: the logo"), for going back to it.
 *
 * What it was before, and why:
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
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { SPLASH_SIZES, splashName } from "../lib/splash";

// The theme's tokens (app/globals.css).
const BG = "#080d13";
const ACCENT = "#34d399";

/** The icon's size on the launch screen, in points, and its corner as iOS rounds an icon. */
const LOGO_PT = 112;
const LOGO_RADIUS = 0.225;

/**
 * The logo, centred a little above the middle where the eye lands: the icon
 * (public/icons/icon.svg, rounded as the home screen rounds it) and the name
 * in the sign-in screen's spaced green capitals.
 */
async function logoScreen(w: number, h: number, dpr: number): Promise<Buffer> {
  const size = Math.round(LOGO_PT * dpr);
  const r = Math.round(size * LOGO_RADIUS);
  const icon = await sharp(readFileSync(join(__dirname, "..", "public", "icons", "icon.svg")))
    .resize(size, size)
    .composite([
      {
        input: Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" fill="#fff"/></svg>`),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  const W = w * dpr;
  const H = h * dpr;
  const left = Math.round((W - size) / 2);
  const top = Math.round(H * 0.42 - size / 2);
  const word = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="${BG}"/>` +
      `<text x="${w / 2 + 2}" y="${(top + size) / dpr + 40}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="17" letter-spacing="4.25" fill="${ACCENT}">LAYL</text>` +
      `</svg>`,
  );
  return sharp(word).composite([{ input: icon, left, top }]).png().toBuffer();
}

async function main() {
  const outDir = join(__dirname, "..", "public", "splash");
  mkdirSync(outDir, { recursive: true });

  for (const [w, h, dpr] of SPLASH_SIZES) {
    const png = await sharp(await logoScreen(w, h, dpr))
      .removeAlpha()
      // Not a palette PNG: with the moon grown to r37 (Nov 26 2026) the
      // quantiser gave the moon's bright centre to the palette's accent green,
      // a green blot behind the word on every size. Full colour is ~4x the
      // bytes and iOS reads these once, when the app is added.
      .png({ compressionLevel: 9 })
      .toBuffer();
    writeFileSync(join(outDir, splashName(w, h, dpr)), png);
    console.log(`${splashName(w, h, dpr)}  ${(png.length / 1024).toFixed(0)}KB`);
  }
}

main();
