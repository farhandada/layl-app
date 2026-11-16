/**
 * The launch screens' sizes and names, shared by the layout (which lists
 * them for iOS) and scripts/build-splash.ts (which draws them). Kept apart
 * from the script so the layout doesn't import an image library.
 *
 * iOS uses a launch image only on an exact match of width, height and pixel
 * ratio, and shows black for any phone missing here.
 */

/** [CSS width, CSS height, device pixel ratio] — every iPhone shape since the SE. */
export const SPLASH_SIZES: [number, number, number][] = [
  [375, 667, 2], // SE 2nd/3rd gen, 8
  [414, 736, 3], // 8 Plus
  [375, 812, 3], // X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 13, 14, 16e
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [430, 932, 3], // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [420, 912, 3], // Air
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
];

export function splashName(w: number, h: number, dpr: number): string {
  return `splash-${w * dpr}x${h * dpr}.png`;
}
