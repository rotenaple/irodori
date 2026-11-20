import { describe, expect, it } from 'vitest';
import {
  computeOutputDimensions,
  computeWorkingDimensions,
  MAX_WORKING_DIMENSION,
} from '../../../utils/processing/downscale';

describe('working-resolution calculation', () => {
  it('processes upscaled output at source resolution', () => {
    const working = computeWorkingDimensions(800, 600, 4);
    expect(working).toMatchObject({ width: 800, height: 600, scale: 1 });
    expect(computeOutputDimensions(800, 600, 4)).toEqual({ width: 3200, height: 2400 });
  });

  it('downscales large sources to roughly 2x the final output', () => {
    const targetUpscale = Math.min(535 / 4000, 355 / 3000);
    const working = computeWorkingDimensions(4000, 3000, targetUpscale);
    const output = computeOutputDimensions(4000, 3000, targetUpscale);

    expect(working.scale).toBeCloseTo(targetUpscale * 2, 5);
    expect(working.width).toBeGreaterThanOrEqual(output.width);
    expect(working.height).toBeGreaterThanOrEqual(output.height);
    expect(working.width).toBeLessThan(4000);
  });

  it('caps very large sources to the maximum working dimension', () => {
    const working = computeWorkingDimensions(8000, 4000, 1);
    expect(working.width).toBe(MAX_WORKING_DIMENSION);
    expect(working.height).toBe(2048);
  });

  it('keeps tiny sources at least one pixel', () => {
    const working = computeWorkingDimensions(1, 1, 0.1);
    expect(working.width).toBe(1);
    expect(working.height).toBe(1);
  });
});
