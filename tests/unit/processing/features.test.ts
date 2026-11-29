import { describe, expect, it } from 'vitest';
import { addRemnantFeatures, extractFeatures } from '../../../utils/processing/features';
import type { ColorGroup } from '../../../types';

function paint(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
}

function group(id: string, hex: string, count: number): ColorGroup {
  return {
    id,
    members: [{ hex, rgb: {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16),
    }, count }],
    totalCount: count,
    representativeHex: hex,
    baseHue: 0,
  };
}

describe('feature extraction', () => {
  it('produces deterministic RLE features with fill, bbox and border flags', () => {
    const width = 24, height = 12;
    const data = new Uint8ClampedArray(width * height * 4);
    paint(data, width, 2, 2, 6, 5, 255, 0, 0);
    paint(data, width, 14, 5, 8, 4, 0, 0, 255);
    const image = { data, width, height } as ImageData;

    const first = extractFeatures(image, 20, 4);
    const second = extractFeatures(image, 20, 4);
    expect(first.features.map((feature) => feature.id)).toEqual(second.features.map((feature) => feature.id));
    expect(first.features).toHaveLength(2);

    const red = first.features.find((feature) => feature.meanHex === '#ff0000')!;
    expect(red.pixelCount).toBe(30);
    expect(red.bbox).toEqual({ x0: 2, y0: 2, x1: 7, y1: 6 });
    expect(red.touchesBorder).toBe(false);
    expect(red.spans).toHaveLength(5);
    expect(red.spans[0]).toEqual({ y: 2, x0: 2, x1: 7 });

    const blue = first.features.find((feature) => feature.meanHex === '#0000ff')!;
    expect(blue.bbox.x1).toBe(21);
    expect(blue.touchesBorder).toBe(false);

    const border = extractFeatures(imageFromBorder(width, height), 20, 4).features[0];
    expect(border.touchesBorder).toBe(true);
    expect(border.centroid.y).toBe(1);
  });

  it('gives every unclaimed pixel to a remnant and preserves exact coverage', () => {
    const width = 20, height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    paint(data, width, 0, 0, 8, 10, 255, 0, 0);
    paint(data, width, 8, 0, 2, 10, 0, 255, 0); // tiny green strip: below minPixels
    paint(data, width, 10, 0, 10, 10, 0, 0, 255);
    const image = { data, width, height } as ImageData;
    const groups = [group('red', '#ff0000', 80), group('blue', '#0000ff', 100)];

    const finished = addRemnantFeatures(image, groups, extractFeatures(image, 20, 25).features);
    const covered = new Set<number>();
    for (const feature of finished) {
      for (const span of feature.spans) {
        for (let x = span.x0; x <= span.x1; x++) covered.add(span.y * width + x);
      }
    }
    expect(covered.size).toBe(width * height);
    // The green strip was too small to be a feature, so it must be a remnant.
    const remnants = finished.filter((feature) => feature.id.startsWith('feature-remnant-'));
    expect(remnants.reduce((sum, feature) => sum + feature.pixelCount, 0)).toBe(20);
    expect(finished.every((feature) => feature.touchesBorder === true)).toBe(true);
  });
});

function imageFromBorder(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  paint(data, width, 0, 0, width, 2, 10, 10, 10);
  paint(data, width, 0, 2, width, height - 2, 250, 250, 250);
  return { data, width, height } as ImageData;
}
