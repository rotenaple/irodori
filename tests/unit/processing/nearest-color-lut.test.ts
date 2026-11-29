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
    // A 1000-colour palette is representative of detailed illustrations; the
    // old brute-force build took over a second at this size.
    const largePalette: PaletteColor[] = Array.from({ length: 1000 }, (_, index) => ({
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
    // Compiled Node builds this in ~110 ms; the instrumented jsdom test
    // environment is roughly 15x slower. The old brute-force build was over
    // a second compiled (far more here), so this still guards the regression.
    expect(elapsed).toBeLessThan(4_000);
  });

  it('matches a brute-force LUT exactly for a large palette', () => {
    let seed = 424242;
    const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const palette: PaletteColor[] = Array.from({ length: 300 }, () => ({
      r: Math.floor(next() * 256),
      g: Math.floor(next() * 256),
      b: Math.floor(next() * 256),
      hex: '#000000',
      id: 'p',
    }));

    const actual = buildNearestColorLut(palette);
    const expected = new Uint32Array(32 * 32 * 32);
    for (let r = 0; r < 32; r++) {
      const rr = Math.round((r / 31) * 255);
      for (let g = 0; g < 32; g++) {
        const gg = Math.round((g / 31) * 255);
        for (let b = 0; b < 32; b++) {
          const bb = Math.round((b / 31) * 255);
          let best = 0;
          let bestDistance = Infinity;
          for (let i = 0; i < palette.length; i++) {
            const dr = rr - palette[i].r;
            const dg = gg - palette[i].g;
            const db = bb - palette[i].b;
            const distance = (dr * dr * 306 + dg * dg * 601 + db * db * 117) >> 10;
            if (distance < bestDistance) {
              bestDistance = distance;
              best = i;
            }
          }
          expected[(r << 10) | (g << 5) | b] = best;
        }
      }
    }

    expect(actual).toEqual(expected);
  });
});
