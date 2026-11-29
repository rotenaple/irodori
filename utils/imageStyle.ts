import type { RecolorMode } from '../types';

export interface ImageStyle {
  /** Fraction of sampled pixels with a distinct exact colour. */
  uniqueRatio: number;
  /** Average local colour change between neighbouring sampled pixels. */
  meanGradient: number;
  /** Fraction of sampled neighbourhoods with a strong colour change. */
  edgeDensity: number;
}

/**
 * Cheap, sampled estimate of how much texture and colour variation an image
 * has. A fixed sample budget keeps the ratios comparable across image sizes.
 */
export function analyzeImageStyle(imageData: ImageData): ImageStyle {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  if (pixelCount === 0) return { uniqueRatio: 0, meanGradient: 0, edgeDensity: 0 };

  // Aim for ~50k samples regardless of image size. Stepping both axes with
  // the same stride gave only pixelCount / stride² samples (625 on a 4 MP
  // image), which made uniqueRatio look large and picked tint mode for flat
  // flags. Comparing each sample with the *next sample* also catches edges
  // that fall between sparse samples.
  const step = Math.max(1, Math.round(Math.sqrt(pixelCount / 50_000)));
  const unique = new Set<number>();
  let samples = 0;
  let gradientSum = 0;
  let gradients = 0;
  let edges = 0;

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const index = y * width + x;
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      unique.add((data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2]);
      samples++;

      const right = x + step < width ? offset + step * 4 : -1;
      const down = y + step < height ? offset + step * width * 4 : -1;
      if (right < 0 && down < 0) continue;
      let gradient = 0;
      for (const neighbour of [right, down]) {
        if (neighbour < 0) continue;
        gradient = Math.max(
          gradient,
          Math.abs(data[offset] - data[neighbour]),
          Math.abs(data[offset + 1] - data[neighbour + 1]),
          Math.abs(data[offset + 2] - data[neighbour + 2])
        );
      }
      gradientSum += gradient;
      gradients++;
      if (gradient > 24) edges++;
    }
  }

  return {
    uniqueRatio: samples > 0 ? unique.size / samples : 0,
    meanGradient: gradients > 0 ? gradientSum / gradients : 0,
    edgeDensity: gradients > 0 ? edges / gradients : 0,
  };
}

/**
 * Flat, vector-like images want absolute palette targets: their groups contain
 * one exact colour and there is no internal variation to preserve. Detailed
 * artwork (anime cells, textured flags, photos) has many shades per group, so
 * tint mode keeps those offsets and preserves the texture.
 */
export function suggestRecolorMode(style: ImageStyle): RecolorMode {
  const flatColours = style.uniqueRatio < 0.005;
  const flatEdges = style.edgeDensity < 0.02;
  return flatColours && flatEdges ? 'palette' : 'tint';
}

/**
 * Distance budget for growing one auto-detected part. Flat art needs only
 * enough room to absorb antialiasing (~16); shaded artwork needs ~20 before
 * highlights and shadows stop splitting a part. Above ~22 hair starts merging
 * into skin, so the range is deliberately narrow.
 */
export function suggestFeatureTolerance(style: ImageStyle): number {
  // A low unique-colour ratio identifies flat art even when a small image has
  // proportionally many edge pixels. Its parts are already separated by exact
  // fills, so a tight budget avoids merging adjacent palette colours.
  if (style.uniqueRatio < 0.02) return 16;
  return Math.max(16, Math.min(22, Math.round(16 + (style.meanGradient - 2) * 0.3)));
}
