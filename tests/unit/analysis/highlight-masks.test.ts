import { describe, expect, it } from 'vitest';
import {
  buildHighlightMasks,
  createPixelHexReader,
  rgbaKey,
} from '../../../utils/highlightMasks';
import type { ColorGroup } from '../../../types';

const red = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 1 };
const blue = { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 1 };

const groups: ColorGroup[] = [
  {
    id: 'red',
    members: [red],
    totalCount: 1,
    representativeHex: '#ff0000',
    baseHue: 0,
  },
  {
    id: 'blue',
    members: [blue],
    totalCount: 1,
    representativeHex: '#0000ff',
    baseHue: 240,
  },
];

describe('highlight masks', () => {
  it('indexes pixels by group and maps member colors to groups', () => {
    const source = new Uint32Array([
      rgbaKey(255, 0, 0),
      rgbaKey(0, 0, 255),
      rgbaKey(255, 0, 0),
      rgbaKey(0, 0, 255),
    ]);
    const masks = buildHighlightMasks(source, groups);

    expect(Array.from(masks.groupIndices[0])).toEqual([0, 2]);
    expect(Array.from(masks.groupIndices[1])).toEqual([1, 3]);
    expect(masks.colorToGroup.get(rgbaKey(255, 0, 0))).toBe(0);
    expect(masks.colorToGroup.get(rgbaKey(0, 0, 255))).toBe(1);
  });

  it('reads cached pixels without a canvas', () => {
    const source = new Uint32Array([rgbaKey(18, 52, 86)]);
    const read = createPixelHexReader(source);
    expect(read(0)).toBe('#123456');
  });

  it('builds masks for a large image within a regression budget', () => {
    const width = 2048;
    const height = 2048;
    const source = new Uint32Array(width * height);
    const palette = Array.from({ length: 10 }, (_, index) =>
      rgbaKey((index * 25) % 256, (index * 47) % 256, (index * 71) % 256)
    );
    for (let i = 0; i < source.length; i++) {
      source[i] = palette[i % palette.length];
    }
    const largeGroups: ColorGroup[] = palette.map((key, index) => {
      const bytes = new Uint8ClampedArray(new Uint32Array([key]).buffer);
      const hex = `#${[bytes[0], bytes[1], bytes[2]]
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('')}`;
      return {
        id: `group-${index}`,
        members: [{ hex, rgb: { r: bytes[0], g: bytes[1], b: bytes[2] }, count: 1 }],
        totalCount: 1,
        representativeHex: hex,
      };
    });

    const start = performance.now();
    const masks = buildHighlightMasks(source, largeGroups);
    const elapsed = performance.now() - start;

    expect(masks.groupIndices.reduce((sum, bucket) => sum + bucket.length, 0)).toBe(source.length);
    expect(elapsed).toBeLessThan(5_000);
  });
});
