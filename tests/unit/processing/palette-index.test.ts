import { describe, expect, it } from 'vitest';
import { buildPaletteIndex, nearestPaletteInGroup, packRgb } from '../../../utils/processing/paletteIndex';
import type { ColorGroup, PaletteColor } from '../../../types';

const palette: PaletteColor[] = [
  { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'group-a', targetHex: '#ff0000' },
  { r: 250, g: 10, b: 10, hex: '#fa0a0a', id: 'group-a', targetHex: '#ff0000' },
  { r: 0, g: 0, b: 255, hex: '#0000ff', id: 'group-b', targetHex: '#0000ff' },
  { r: 10, g: 10, b: 250, hex: '#0a0afa', id: 'group-b', targetHex: '#0000ff' },
];

const groups: ColorGroup[] = [
  {
    id: 'group-a',
    members: [
      { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 },
      { hex: '#fa0a0a', rgb: { r: 250, g: 10, b: 10 }, count: 2 },
    ],
    totalCount: 12,
    representativeHex: '#ff0000',
    baseHue: 0,
  },
  {
    id: 'group-b',
    members: [
      { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 },
      { hex: '#0a0afa', rgb: { r: 10, g: 10, b: 250 }, count: 1 },
    ],
    totalCount: 9,
    representativeHex: '#0000ff',
    baseHue: 240,
  },
];

describe('palette index', () => {
  it('maps every palette entry of a group to that group', () => {
    const index = buildPaletteIndex(palette, groups);

    expect(Array.from(index.paletteToGroup)).toEqual([0, 0, 1, 1]);
    expect(Array.from(index.paletteToGroupKey)).toEqual([0, 0, 1, 1]);
  });

  it('keeps exact member colors at their own palette index', () => {
    const index = buildPaletteIndex(palette, groups);

    expect(index.colorToPaletteIdx.get(packRgb(255, 0, 0))).toBe(0);
    expect(index.colorToPaletteIdx.get(packRgb(250, 10, 10))).toBe(1);
    expect(index.colorToPaletteIdx.get(packRgb(0, 0, 255))).toBe(2);
    expect(index.colorToPaletteIdx.get(packRgb(10, 10, 250))).toBe(3);
  });

  it('precomputes a representative palette index for every group', () => {
    const index = buildPaletteIndex(palette, groups);

    expect(index.groupKeyToPaletteIdx[0]).toBe(0);
    expect(index.groupKeyToPaletteIdx[1]).toBe(2);

    const standalone = buildPaletteIndex(
      [{ r: 1, g: 2, b: 3, hex: '#010203', id: 'manual-1' }],
      []
    );
    expect(standalone.groupKeyToPaletteIdx[0]).toBe(0);
  });

  it('computes canonical group colors as member averages', () => {
    const index = buildPaletteIndex(palette, groups);

    expect(index.colorR[0]).toBe(Math.round((255 + 250) / 2));
    expect(index.colorG[0]).toBe(Math.round((0 + 10) / 2));
    expect(index.colorB[0]).toBe(Math.round((0 + 10) / 2));
    expect(index.colorR[1]).toBe(Math.round((0 + 10) / 2));
  });

  it('selects the nearest group member for edge reassignment', () => {
    const index = buildPaletteIndex(palette, groups);

    // Group "a" has #ff0000 (index 0) and #fa0a0a (index 1). A near-red edge
    // pixel must resolve to the closer member, not always the first one.
    expect(nearestPaletteInGroup(index, 0, 250, 8, 8)).toBe(1);
    expect(nearestPaletteInGroup(index, 0, 255, 0, 0)).toBe(0);
    expect([0, 1]).toContain(nearestPaletteInGroup(index, 0, 0, 0, 255)); // stays in group
  });

  it('stays exact for a large group without scanning every member per pixel', () => {
    let seed = 99991;
    const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const bigPalette: PaletteColor[] = Array.from({ length: 300 }, () => {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      return { r, g, b, hex, id: 'big' };
    });
    const bigGroup: ColorGroup = {
      id: 'big',
      members: bigPalette.map((color) => ({ hex: color.hex, rgb: { r: color.r, g: color.g, b: color.b }, count: 1 })),
      totalCount: bigPalette.length,
      representativeHex: bigPalette[0].hex,
    };
    const index = buildPaletteIndex(bigPalette, [bigGroup]);

    for (let i = 0; i < 400; i++) {
      const r = Math.floor(next() * 256);
      const g = Math.floor(next() * 256);
      const b = Math.floor(next() * 256);
      let expected = 0;
      let bestDistance = Infinity;
      for (let j = 0; j < bigPalette.length; j++) {
        const dr = r - bigPalette[j].r;
        const dg = g - bigPalette[j].g;
        const db = b - bigPalette[j].b;
        const distance = (dr * dr * 306 + dg * dg * 601 + db * db * 117) >> 10;
        if (distance < bestDistance) {
          bestDistance = distance;
          expected = j;
        }
      }
      expect(nearestPaletteInGroup(index, 0, r, g, b)).toBe(expected);
    }
  });

  it('handles standalone palette keys outside groups', () => {
    const index = buildPaletteIndex(palette, groups);
    expect(nearestPaletteInGroup(index, groups.length + 2, 10, 10, 250)).toBe(2);
  });

  it('does not overflow past the 16-bit index range', () => {
    const count = 34_000;
    const manyPalette: PaletteColor[] = [];
    const manyGroups: ColorGroup[] = [];
    for (let i = 0; i < count; i++) {
      const r = i & 255, g = (i >> 8) & 255, b = (i * 7) & 255;
      const hex = `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
      manyPalette.push({ r, g, b, hex, id: `g${i}` });
      manyGroups.push({
        id: `g${i}`,
        members: [{ hex, rgb: { r, g, b }, count: 1 }],
        totalCount: 1,
        representativeHex: hex,
      });
    }

    const index = buildPaletteIndex(manyPalette, manyGroups);
    expect(index.groupCount).toBe(count);
    expect(index.paletteToGroupKey[33_999]).toBe(33_999);
    expect(index.paletteToGroup[33_999]).toBe(33_999);
    expect(nearestPaletteInGroup(index, 33_999, 0, 0, 0)).toBe(33_999);
  });

  it('handles groups with no palette entries without throwing', () => {
    const disabledGroup: ColorGroup = {
      id: 'group-disabled',
      members: [{ hex: '#00ff00', rgb: { r: 0, g: 255, b: 0 }, count: 1 }],
      totalCount: 1,
      representativeHex: '#00ff00',
    };
    const index = buildPaletteIndex(palette, [...groups, disabledGroup]);
    expect(index.paletteToGroup).toHaveLength(4);
    expect(index.groupKeyToPaletteIdx[2]).toBe(0);
  });
});
