import { describe, expect, it } from 'vitest';
import { gaussianSpatialWeight } from '../../../utils/processing/spatialWeights';

describe('gaussianSpatialWeight', () => {
  it('is centred at one and falls off symmetrically with distance', () => {
    expect(gaussianSpatialWeight(0, 0)).toBe(1);
    expect(gaussianSpatialWeight(1, 0)).toBeCloseTo(gaussianSpatialWeight(-1, 0), 12);
    expect(gaussianSpatialWeight(0, 2)).toBeCloseTo(gaussianSpatialWeight(0, -2), 12);
    expect(gaussianSpatialWeight(2, 0)).toBeLessThan(gaussianSpatialWeight(1, 0));
    expect(gaussianSpatialWeight(1, 1)).toBeLessThan(gaussianSpatialWeight(1, 0));
  });

  it('changes continuously across a source-pixel boundary (no integer tiers)', () => {
    const step = 0.01;
    let largestJump = 0;
    for (let x = -2; x <= 2; x += step) {
      const before = gaussianSpatialWeight(x, 0);
      const after = gaussianSpatialWeight(x + step, 0);
      largestJump = Math.max(largestJump, Math.abs(after - before));
    }
    // Hard 1 / 0.5 / 0.2 tiers jump by ~0.5 at a whole-pixel boundary; a
    // 0.01 move must never change the influence by more than a few percent.
    expect(largestJump).toBeLessThan(0.01);
  });

  it('keeps distant groups negligible so interiors do not take a neighbour tint', () => {
    expect(gaussianSpatialWeight(2, 0)).toBeLessThan(0.08);
    expect(gaussianSpatialWeight(3, 0)).toBeLessThan(0.003);
  });
});
