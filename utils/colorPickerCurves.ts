/**
 * Perceptual mappings shared by the color picker canvas and its cache.
 * Keeping one copy prevents the picker marker from drifting away from the
 * colors actually rendered underneath it.
 */

export const perceptualToHue = (t: number): number => {
  if (t < 0.15) return (t / 0.15) * 45;
  if (t < 0.3) return 45 + ((t - 0.15) / 0.15) * 30;
  if (t < 0.45) return 75 + ((t - 0.3) / 0.15) * 75;
  if (t < 0.6) return 150 + ((t - 0.45) / 0.15) * 50;
  if (t < 0.8) return 200 + ((t - 0.6) / 0.2) * 80;
  return 280 + ((t - 0.8) / 0.2) * 80;
};

export const hueToPerceptual = (h: number): number => {
  if (h < 45) return (h / 45) * 0.15;
  if (h < 75) return 0.15 + ((h - 45) / 30) * 0.15;
  if (h < 150) return 0.3 + ((h - 75) / 75) * 0.15;
  if (h < 200) return 0.45 + ((h - 150) / 50) * 0.15;
  if (h < 280) return 0.6 + ((h - 200) / 80) * 0.2;
  return 0.8 + ((h - 280) / 80) * 0.2;
};

export const GAMMA_LIGHT = 0.7;
export const GAMMA_DARK = 0.5;

/** Vertical position (0..1) -> HSL lightness (0..100). */
export const yToLightness = (yRatio: number): number => {
  if (yRatio <= 0.5) {
    return 100 - 50 * Math.pow(yRatio * 2, GAMMA_LIGHT);
  }
  return 50 * Math.pow((1 - yRatio) * 2, GAMMA_DARK);
};

/** HSL lightness (0..100) -> vertical position (0..100 percent). */
export const lightnessToY = (lightness: number): number => {
  if (lightness >= 50) {
    return (Math.pow((100 - lightness) / 50, 1 / GAMMA_LIGHT) / 2) * 100;
  }
  return (1 - Math.pow(lightness / 50, 1 / GAMMA_DARK) / 2) * 100;
};
