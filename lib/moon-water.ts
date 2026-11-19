/**
 * The moonlit water both night scenes draw: the sign-in screen
 * (app/login/page.tsx) and the streak moment
 * (components/streak-celebration.tsx). One geometry, so the two are the same
 * sea — the streak moment used to draw its own light as evenly spaced bars,
 * which read as an icon rather than a reflection (owner, Nov 2026).
 *
 * Pure numbers, in the caller's SVG units.
 */

/**
 * One swell's outline, filled down to `bottom`. The path runs one wavelength
 * past both edges, so drifting it sideways by exactly one wavelength
 * (app/globals.css, login-wave) loops without a seam.
 */
export function wavePath(
  top: number,
  amp: number,
  len: number,
  phase: number,
  width = 390,
  bottom = 470,
): string {
  let d = `M${-len} ${bottom}`;
  for (let x = -len; x <= width + len; x += 6) {
    const y = top + Math.sin((x / len) * Math.PI * 2 + phase) * amp;
    d += `L${x} ${y.toFixed(1)}`;
  }
  return `${d}L${width + len} ${bottom}Z`;
}

/**
 * The moon's light on the water as [x, y, width, height] strokes: broken,
 * wide at the horizon and narrowing toward the viewer, wobbling side to side
 * about `cx`. Every third row is split in two, the way a reflection breaks on
 * moving water. Drawn as rounded rects, each shimmering on its own.
 */
export function glade(
  seed: number,
  top: number,
  bottom: number,
  maxW: number,
  minW: number,
  cx: number,
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let y = top, i = 0; y < bottom; i++) {
    const t = (y - top) / (bottom - top);
    const w = maxW * (1 - t) + minW * t;
    const mid = cx + Math.sin(i * 1.7 + seed) * 10 * (1 - t * 0.5);
    const h = +(2.4 + t * 2).toFixed(1);
    if (i % 3 === 0) {
      const sw = w * 0.42;
      out.push([mid - w / 2, y, sw, h], [mid + w / 2 - sw, y, sw, h]);
    } else {
      const sw = w * (0.6 + 0.4 * Math.abs(Math.sin(i * 2.3)));
      out.push([mid - sw / 2, y, sw, h]);
    }
    y += 7 + t * 9;
  }
  return out.map((r) => r.map((n) => +n.toFixed(1)) as [number, number, number, number]);
}
