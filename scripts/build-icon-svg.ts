/**
 * Writes public/icons/icon.svg, the master that scripts/build-icons.ts and
 * scripts/build-splash.ts render from.
 *
 *   npx tsx scripts/build-icon-svg.ts && npx tsx scripts/build-icons.ts && npx tsx scripts/build-splash.ts
 *
 * **Since Nov 30 2026 the icon is the moon alone**, full, with a face: the same
 * moon, sky and glow as below, the word gone and soft seas and craters where it
 * was. The owner asked for "just a moon and no layl in arabic" and picked 2 of
 * mockups/app-icon/moononly.ts over the word lifted off (an empty middle: a
 * mint dot at Home Screen size), a moon a few nights short of full, and a
 * crescent. Two rounds followed: every phase with its dark side showing was
 * turned down in a word (moononly2.ts), and of five close relatives of 2 —
 * darker, the real seas, calmer, craters with depth, brighter — they kept 2 as
 * it was (moononly3.ts). The craters that stood at the rim to clear the word
 * are gone with it; nothing here needs WebKit any more, so the master is pure
 * vector. components/mark.tsx, the one-colour mark beside the app's name, still
 * cuts the word out of a moon: that one is the owner's to change.
 *
 * What it was, Nov 25 to Nov 30 2026: the icon was لَيْل written in the moon (D of
 * mockups/app-icon, the owner's pick over eleven others in three rounds; they
 * weighed a plain crescent against it for non-Arabic readers and chose this:
 * it reads as a moon to anyone, and as the name to those who read it). It was
 * a cratered moon setting into three green swells on black.
 *
 * Nov 26 2026, M4 of round five: the same idea in the app's own colours, which
 * the first version's royal navy and navy ink were not (the owner: "not
 * matching the colors we have right now inside the app"). Every colour below
 * is the app's: the sky runs from the page background (#080d13, globals.css)
 * into the sea's top tone (#0f1e31, night-sky.tsx); the moon, its glow and its
 * crater colour are night-sky.tsx's and streak-moon.tsx's; the word is in the
 * page background. Then, asked to make it "more obvious that it's a moon but
 * a little bit more subtle", three light touches together: faint craters kept
 * clear of the word, a limb that darkens toward the edge, and a soft shadow on
 * the right as a day short of full. The shadow is a gradient, not a blur:
 * WebKit would not blur inside the clip, and librsvg needn't be trusted to.
 *
 * Why the word is a picture inside the SVG and not <text>: build-icons renders
 * with sharp, whose librsvg has no Amiri and no Arabic shaping worth trusting,
 * and nothing here turns glyphs into outlines (no fontTools, no opentype). So
 * WebKit, which shapes Arabic properly, draws the word alone in Amiri on a
 * transparent page at the icon's own coordinates, and that image is laid over
 * the vector moon. 1024px across covers every size rendered from it (512 at
 * most); the moon and sky stay vector.
 *
 * Later on Nov 26 2026, B1 of mockups/app-icon/bigger.ts: the moon and the word
 * 12% bigger (SCALE), nothing else moved. At r33 a third of the tile's width
 * was empty sky and the word read a size small beside icons that fill their
 * tile. 21% (the mask's ceiling) was mocked too and turned down: the glow was
 * all but gone and it read as a pale disc, not a moon in a sky. The glow keeps
 * to the tile (r50) and is not scaled, or its square edge would show.
 *
 * Maskable: the moon is r33 x SCALE = r37 at the centre, inside the 40 a mask
 * keeps.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const SCALE = 1.12;
const GROW = `translate(50 50) scale(${SCALE}) translate(-50 -50)`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100">
  <!-- Written by scripts/build-icon-svg.ts; edit that, not this. -->
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d13"/><stop offset="1" stop-color="#0f1e31"/></linearGradient>
    <radialGradient id="glow"><stop offset=".62" stop-color="#d1fae5" stop-opacity=".18"/><stop offset="1" stop-color="#d1fae5" stop-opacity="0"/></radialGradient>
    <radialGradient id="moon" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#f0fdf6"/><stop offset="1" stop-color="#a7d9c2"/></radialGradient>
    <radialGradient id="limb" cx="38%" cy="34%" r="70%"><stop offset=".55" stop-color="#3d6b5c" stop-opacity="0"/><stop offset="1" stop-color="#3d6b5c" stop-opacity=".38"/></radialGradient>
    <radialGradient id="phase" gradientUnits="userSpaceOnUse" cx="34" cy="50" r="52"><stop offset=".66" stop-color="#0a1422" stop-opacity="0"/><stop offset=".86" stop-color="#0a1422" stop-opacity=".5"/><stop offset="1" stop-color="#0a1422" stop-opacity=".62"/></radialGradient>
    <clipPath id="disc"><circle cx="50" cy="50" r="33"/></clipPath>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".8"/></filter>
    <filter id="softer" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
  </defs>
  <rect width="100" height="100" fill="url(#sky)"/>
  <circle cx="50" cy="50" r="50" fill="url(#glow)"/>
  <g transform="${GROW}">
  <circle cx="50" cy="50" r="33" fill="url(#moon)"/>
  <g clip-path="url(#disc)" fill="#86b8a1">
    <g filter="url(#softer)"><ellipse cx="40" cy="38" rx="11" ry="9" opacity=".34"/><ellipse cx="57" cy="47" rx="9" ry="11" opacity=".3"/><ellipse cx="44" cy="62" rx="8" ry="6" opacity=".26"/><ellipse cx="64" cy="66" rx="6" ry="5" opacity=".24"/></g>
    <g filter="url(#soft)"><circle cx="30" cy="54" r="3" opacity=".3"/><circle cx="56" cy="27" r="2.6" opacity=".28"/><circle cx="70" cy="40" r="2.2" opacity=".26"/><circle cx="52" cy="73" r="2.4" opacity=".26"/></g>
  </g>
  <circle cx="50" cy="50" r="33" fill="url(#limb)" opacity=".8"/>
  <circle cx="50" cy="50" r="33" fill="url(#phase)" opacity=".75"/>
  </g>
</svg>
`;
writeFileSync(join(root, "public", "icons", "icon.svg"), svg);
console.log(`wrote public/icons/icon.svg (${Math.round(svg.length / 1024)} KB)`);
