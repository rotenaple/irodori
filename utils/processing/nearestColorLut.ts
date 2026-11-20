import type { PaletteColor } from '../../types';
import { perceptualDistSq } from './distance';

export const NEAREST_LUT_BITS = 5;
export const NEAREST_LUT_SIZE = 1 << NEAREST_LUT_BITS;

/**
 * Build a 32x32x32 RGB lookup table mapping quantized source colors to the
 * nearest palette index. Building it once is much cheaper than scanning the
 * palette for every anti-aliased edge color.
 */
export function buildNearestColorLut(
  palette: PaletteColor[],
  bits: number = NEAREST_LUT_BITS
): Uint16Array {
  const size = 1 << bits;
  const max = size - 1;
  const lut = new Uint16Array(size * size * size);
  if (palette.length === 0) return lut;

  for (let r = 0; r < size; r++) {
    const rr = Math.round((r / max) * 255);
    for (let g = 0; g < size; g++) {
      const gg = Math.round((g / max) * 255);
      for (let b = 0; b < size; b++) {
        const bb = Math.round((b / max) * 255);
        let bestIndex = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < palette.length; i++) {
          const distance = perceptualDistSq(rr, gg, bb, palette[i].r, palette[i].g, palette[i].b);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
          }
        }
        lut[(r << (bits * 2)) | (g << bits) | b] = bestIndex;
      }
    }
  }

  return lut;
}

export function lookupNearestColor(
  lut: Uint16Array,
  r: number,
  g: number,
  b: number,
  bits: number = NEAREST_LUT_BITS
): number {
  const shift = 8 - bits;
  return lut[((r >> shift) << (bits * 2)) | ((g >> shift) << bits) | (b >> shift)];
}
