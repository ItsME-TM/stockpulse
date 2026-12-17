/**
 * iPhone launch images (public/splash), drawn by scripts/generate-splash-images.py.
 * iOS only shows one whose size matches the phone exactly, so every screen shape needs its own.
 * Keep this list in sync with SPLASH_DEVICES in that script.
 */
export const SPLASH_DEVICES: ReadonlyArray<readonly [width: number, height: number, ratio: number]> = [
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
  [420, 912, 3], // Air
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [430, 932, 3], // 14 Pro Max, 15 Plus / Pro Max, 16 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [428, 926, 3], // 12 / 13 Pro Max, 14 Plus
  [390, 844, 3], // 12, 13, 14, 16e
  [375, 812, 3], // X, XS, 11 Pro, 12 / 13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [414, 736, 3], // 6 / 7 / 8 Plus
  [375, 667, 2], // 6 / 7 / 8, SE 2nd and 3rd gen
  [320, 568, 2], // SE 1st gen
];

export const splashImagePath = (width: number, height: number, ratio: number) =>
  `/splash/launch-${width * ratio}x${height * ratio}.png`;

export const appleStartupImages = SPLASH_DEVICES.map(([width, height, ratio]) => ({
  url: splashImagePath(width, height, ratio),
  media:
    `(device-width: ${width}px) and (device-height: ${height}px) and ` +
    `(-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
}));
