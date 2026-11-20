import { describe, expect, it } from 'vitest';
import {
  buildNearestColorLut,
  lookupNearestColor,
} from '../../../utils/processing/nearestColorLut';
import type { PaletteColor } from '../../../types';

const palette: PaletteColor[] = [
  { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'red' },
  { r: 0, g: 0, b: 255, hex: '#0000ff', id: 'blue' },
];

describe('nearest-color LUT', () => {
  it('maps pure and near colors to the nearest palette index', () => {
    const lut = buildNearestColorLut(palette);
    expect(lookupNearestColor(lut, 255, 0, 0)).toBe(0);
    expect(lookupNearestColor(lut, 240, 10, 10)).toBe(0);
    expect(lookupNearestColor(lut, 0, 0, 255)).toBe(1);
    expect(lookupNearestColor(lut, 10, 10, 240)).toBe(1);
  });

  it('returns index 0 for an empty palette without throwing', () => {
    const lut = buildNearestColorLut([]);
    expect(lookupNearestColor(lut, 12, 34, 56)).toBe(0);
  });

  it('builds a large palette LUT within a regression budget', () => {
    const largePalette: PaletteColor[] = Array.from({ length: 100 }, (_, index) => ({
      r: (index * 37) % 256,
      g: (index * 73) % 256,
      b: (index * 109) % 256,
      hex: '#000000',
      id: `p-${index}`,
    }));

    const start = performance.now();
    const lut = buildNearestColorLut(largePalette);
    const elapsed = performance.now() - start;

    expect(lut).toHaveLength(32 * 32 * 32);
    expect(elapsed).toBeLessThan(5_000);
  });
});
