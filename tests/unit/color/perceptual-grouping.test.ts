import { describe, expect, it } from 'vitest';
import {
  extractColorGroups,
  getColorDistance,
  hexToHsl,
  hexToRgb,
  transferColorOffset,
} from '../../../utils/colorUtils';

function imageWith(colors: [number, number, number, number][]) {
  const width = colors.length;
  const data = new Uint8ClampedArray(width * 4);
  colors.forEach((color, index) => {
    data[index * 4] = color[0];
    data[index * 4 + 1] = color[1];
    data[index * 4 + 2] = color[2];
    data[index * 4 + 3] = color[3];
  });
  return new ImageData(data, width, 1);
}

describe('hue-aware grouping distance', () => {
  it('separates dark red from dark blue even at a high threshold', () => {
    const distance = getColorDistance({ r: 40, g: 0, b: 0 }, { r: 0, g: 0, b: 40 });
    expect(distance).toBeGreaterThan(85);

    const result = extractColorGroups(imageWith([
      [40, 0, 0, 255],
      [0, 0, 40, 255],
    ]), 85);
    expect(result.groups).toHaveLength(2);
  });

  it('keeps lightness folds of the same hue together', () => {
    const distance = getColorDistance({ r: 255, g: 0, b: 0 }, { r: 160, g: 0, b: 0 });
    expect(distance).toBeLessThan(45);

    const result = extractColorGroups(imageWith([
      [255, 0, 0, 255],
      [160, 0, 0, 255],
    ]), 45);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].members).toHaveLength(2);
  });

  it('still groups greys and whites by lightness', () => {
    const distance = getColorDistance({ r: 255, g: 255, b: 255 }, { r: 200, g: 200, b: 200 });
    expect(distance).toBeLessThan(45);
  });

  it('penalises hue only for saturated colours', () => {
    const saturated = getColorDistance({ r: 255, g: 0, b: 0 }, { r: 0, g: 0, b: 255 });
    const desaturated = getColorDistance({ r: 120, g: 60, b: 60 }, { r: 60, g: 60, b: 120 });
    expect(saturated).toBeGreaterThan(desaturated);
  });
});

describe('transferColorOffset', () => {
  it('maps the representative exactly to the target', () => {
    expect(transferColorOffset('#ff0000', '#ff0000', '#00ff00')).toBe('#00ff00');
    expect(transferColorOffset('#ffffff', '#ffffff', '#000000')).toBe('#000000');
  });

  it('keeps a darker fold darker after recolouring', () => {
    const result = transferColorOffset('#800000', '#ff0000', '#00ff00');
    const hsl = hexToHsl(result)!;

    expect(Math.abs(hsl.h - 120)).toBeLessThan(5);
    expect(hsl.l).toBeLessThan(50);
  });

  it('preserves the lightness offset of a fold', () => {
    const member = hexToHsl('#800000')!;
    const representative = hexToHsl('#ff0000')!;
    const target = hexToHsl('#00ff00')!;
    const output = hexToHsl(transferColorOffset('#800000', '#ff0000', '#00ff00'))!;

    expect(output.l - target.l).toBeCloseTo(member.l - representative.l, 0);
  });

  it('keeps the target hue while preserving a fold’s saturation difference', () => {
    const representativeHex = transferColorOffset('#ff0000', '#ff0000', '#00ff00');
    const paleHex = transferColorOffset('#ff8080', '#ff0000', '#00ff00');
    const representative = hexToHsl(representativeHex)!;
    const paleFold = hexToHsl(paleHex)!;
    const chroma = (hex: string) => {
      const rgb = hexToRgb(hex)!;
      return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
    };

    expect(Math.abs(paleFold.h - representative.h)).toBeLessThan(5);
    expect(chroma(paleHex)).toBeLessThan(chroma(representativeHex));
    expect(paleFold.l).toBeGreaterThan(representative.l);
  });

  it('keeps achromatic folds neutral instead of tinting them', () => {
    const whiteFold = hexToHsl(transferColorOffset('#f0f0f0', '#ff0000', '#00ff00'))!;
    expect(whiteFold.s).toBeLessThan(10);
    expect(whiteFold.l).toBeGreaterThan(80);
  });

  it('clamps offsets that would exceed the colour range', () => {
    const bright = transferColorOffset('#ffffff', '#808080', '#000000');
    expect(hexToHsl(bright)!.l).toBeGreaterThan(0);
  });
});
