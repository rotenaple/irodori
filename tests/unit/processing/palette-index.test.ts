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

  it('handles standalone palette keys outside groups', () => {
    const index = buildPaletteIndex(palette, groups);
    expect(nearestPaletteInGroup(index, groups.length + 2, 10, 10, 250)).toBe(2);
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
