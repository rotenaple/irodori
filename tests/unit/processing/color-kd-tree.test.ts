import { describe, expect, it } from 'vitest';
import { ColorKdTree } from '../../../utils/processing/colorKdTree';
import { perceptualDistSq } from '../../../utils/processing/distance';
import type { PaletteColor } from '../../../types';

function bruteNearest(colors: PaletteColor[], r: number, g: number, b: number): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < colors.length; i++) {
    const distance = perceptualDistSq(r, g, b, colors[i].r, colors[i].g, colors[i].b);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

describe('color k-d tree', () => {
  it('returns -1 for an empty colour set', () => {
    expect(new ColorKdTree([]).nearest(12, 34, 56)).toBe(-1);
  });

  it('matches a full scan exactly on deterministic random palettes', () => {
    let seed = 1234567;
    const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const colors: PaletteColor[] = Array.from({ length: 400 }, () => {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      return { r, g, b, hex: '#000000', id: 'p' };
    });
    const tree = new ColorKdTree(colors);

    for (let i = 0; i < 4000; i++) {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      expect(tree.nearest(r, g, b)).toBe(bruteNearest(colors, r, g, b));
    }
  });

  it('honours a hint without changing the result', () => {
    let seed = 7654321;
    const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const colors: PaletteColor[] = Array.from({ length: 250 }, () => {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      return { r, g, b, hex: '#000000', id: 'p' };
    });
    const tree = new ColorKdTree(colors);

    for (let i = 0; i < 2000; i++) {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      const hint = i === 0 ? -1 : i % colors.length;
      expect(tree.nearest(r, g, b, hint)).toBe(bruteNearest(colors, r, g, b));
    }
  });

  it('breaks ties by palette order', () => {
    const colors: PaletteColor[] = [
      { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'a' },
      { r: 0, g: 0, b: 255, hex: '#0000ff', id: 'b' },
      { r: 0, g: 255, b: 0, hex: '#00ff00', id: 'c' },
    ];
    const tree = new ColorKdTree(colors);
    // Equal distance to red and blue; the earlier palette entry must win.
    expect(tree.nearest(128, 0, 128)).toBe(0);
  });
});
