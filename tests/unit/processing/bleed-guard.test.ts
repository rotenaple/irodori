import { describe, expect, it } from 'vitest';
import { buildPaletteIndex } from '../../../utils/processing/paletteIndex';
import { applyBleedGuard } from '../../../utils/processing/bleedGuard';
import type { ColorGroup, PaletteColor } from '../../../types';

const palette: PaletteColor[] = [
  { r: 0, g: 0, b: 255, hex: '#0000ff', id: 'group-blue', targetHex: '#0000ff' },
  { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'group-red', targetHex: '#ff0000' },
];

const groups: ColorGroup[] = [
  {
    id: 'group-blue',
    members: [{ hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 1 }],
    totalCount: 1,
    representativeHex: '#0000ff',
    baseHue: 240,
  },
  {
    id: 'group-red',
    members: [{ hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 1 }],
    totalCount: 1,
    representativeHex: '#ff0000',
    baseHue: 0,
  },
];

function makeInput(width: number, height: number, indices: number[]) {
  const index = buildPaletteIndex(palette, groups);
  const pixels = new Uint8ClampedArray(width * height * 4);
  indices.forEach((paletteIndex, i) => {
    const entry = palette[paletteIndex];
    if (!entry) return;
    pixels[i * 4] = entry.r;
    pixels[i * 4 + 1] = entry.g;
    pixels[i * 4 + 2] = entry.b;
    pixels[i * 4 + 3] = 255;
  });
  return {
    width,
    height,
    indices: new Int16Array(indices),
    pixels,
    paletteIndex: index,
    edgeProtection: 100,
    vertexInertia: 0,
  };
}

describe('bleed guard', () => {
  it('preserves the image border instead of defaulting it to palette index 0', () => {
    // Border and most of the image are red (palette index 1); the center is
    // blue (palette index 0). The old implementation copied an all-zero temp
    // map over the border after the first iteration.
    const width = 5;
    const height = 5;
    const indices = Array.from({ length: width * height }, () => 1);
    indices[2 * width + 2] = 0;

    const input = makeInput(width, height, indices);
    const output = applyBleedGuard(input);

    for (let x = 0; x < width; x++) {
      expect(output[x]).toBe(1);
      expect(output[(height - 1) * width + x]).toBe(1);
    }
    for (let y = 0; y < height; y++) {
      expect(output[y * width]).toBe(1);
      expect(output[y * width + width - 1]).toBe(1);
    }
  });

  it('does not mutate the input map', () => {
    const width = 5;
    const height = 5;
    const indices = Array.from({ length: width * height }, () => 1);
    indices[12] = 0;
    const input = makeInput(width, height, indices);
    const before = Array.from(input.indices);

    applyBleedGuard(input);

    expect(Array.from(input.indices)).toEqual(before);
  });

  it('returns an unchanged copy for a flat image', () => {
    const width = 4;
    const height = 4;
    const input = makeInput(width, height, Array.from({ length: width * height }, () => 1));
    const output = applyBleedGuard(input);
    expect(Array.from(output)).toEqual(Array.from(input.indices));
  });

  it('leaves preserved (-1) pixels untouched', () => {
    const width = 5;
    const height = 5;
    const indices = Array.from({ length: width * height }, () => 1);
    indices[12] = -1;
    const input = makeInput(width, height, indices);

    const output = applyBleedGuard(input);
    expect(output[12]).toBe(-1);
    expect(output[0]).toBe(1);
    expect(output[width * height - 1]).toBe(1);
  });

  it('returns an unchanged copy when edge protection is off', () => {
    const width = 5;
    const height = 5;
    const indices = Array.from({ length: width * height }, () => 1);
    indices[12] = 0;
    const input = { ...makeInput(width, height, indices), edgeProtection: 0 };
    const output = applyBleedGuard(input);
    expect(Array.from(output)).toEqual(indices);
  });
});
