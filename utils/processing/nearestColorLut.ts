import type { PaletteColor } from '../../types';
import { ColorKdTree } from './colorKdTree';

export const NEAREST_LUT_BITS = 5;
export const NEAREST_LUT_SIZE = 1 << NEAREST_LUT_BITS;

/**
 * Build a 32x32x32 RGB lookup table mapping quantized source colors to the
 * nearest palette index.
 *
 * A k-d tree over the palette answers each of the 32 768 cell queries in a
 * handful of distance calculations instead of scanning the whole palette.
 */
export function buildNearestColorLut(
  palette: PaletteColor[],
  bits: number = NEAREST_LUT_BITS
): Uint32Array {
  const size = 1 << bits;
  const max = size - 1;
  const lut = new Uint32Array(size * size * size);
  if (palette.length === 0) return lut;

  const tree = new ColorKdTree(palette);
  for (let r = 0; r < size; r++) {
    const rr = Math.round((r / max) * 255);
    for (let g = 0; g < size; g++) {
      const gg = Math.round((g / max) * 255);
      let hint = -1;
      for (let b = 0; b < size; b++) {
        const bb = Math.round((b / max) * 255);
        hint = tree.nearest(rr, gg, bb, hint);
        lut[(r << (bits * 2)) | (g << bits) | b] = hint;
      }
    }
  }

  return lut;
}

export function lookupNearestColor(
  lut: Uint32Array,
  r: number,
  g: number,
  b: number,
  bits: number = NEAREST_LUT_BITS
): number {
  const shift = 8 - bits;
  return lut[((r >> shift) << (bits * 2)) | ((g >> shift) << bits) | (b >> shift)];
}
