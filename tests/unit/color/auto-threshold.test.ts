import { describe, expect, it } from 'vitest';
import {
  chooseDistanceThreshold,
  extractColorGroupsAuto,
  hslToHex,
  hexToRgb,
} from '../../../utils/colorUtils';

function frequencyMap(colors: { hex: string; count: number }[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const color of colors) result[color.hex] = color.count;
  return result;
}

function imageFromHexes(hexes: string[]): ImageData {
  const width = 16;
  const height = Math.ceil(hexes.length / width);
  const data = new Uint8ClampedArray(width * height * 4);
  hexes.forEach((hex, index) => {
    const rgb = hexToRgb(hex)!;
    const offset = index * 4;
    data[offset] = rgb.r;
    data[offset + 1] = rgb.g;
    data[offset + 2] = rgb.b;
    data[offset + 3] = 255;
  });
  return { data, width, height } as ImageData;
}

describe('automatic grouping distance', () => {
  it('keeps a high threshold for flat images with a few exact colours', () => {
    const map = frequencyMap([
      { hex: '#ff0000', count: 100 },
      { hex: '#0000ff', count: 100 },
      { hex: '#00ff00', count: 100 },
      { hex: '#ffffff', count: 100 },
    ]);
    expect(chooseDistanceThreshold(map, 400)).toBeGreaterThanOrEqual(45);
  });

  it('lowers the threshold when detailed colours would merge into one group', () => {
    // Six grey bands separated by ~22 in weighted lightness distance: a high
    // threshold folds them into one huge group, a low one keeps them apart.
    const hexes: string[] = [];
    for (const lightness of [12, 30, 48, 66, 84, 98]) {
      for (let shade = 0; shade < 12; shade++) {
        hexes.push(hslToHex(0, 0, Math.min(100, lightness + shade - 6)).toLowerCase());
      }
    }
    const map = frequencyMap(hexes.map((hex) => ({ hex, count: 10 })));
    const threshold = chooseDistanceThreshold(map, hexes.length * 10);
    expect(threshold).toBeLessThan(45);
    expect(threshold).toBeGreaterThanOrEqual(10);
  });

  it('produces a suggested threshold that keeps the largest group from dominating', () => {
    const hexes: string[] = [];
    for (let hue = 0; hue < 360; hue += 15) {
      for (let shade = 0; shade < 8; shade++) {
        hexes.push(hslToHex(hue, 70, 25 + shade * 6).toLowerCase());
      }
    }
    const result = extractColorGroupsAuto(imageFromHexes(hexes));
    expect(result.suggestedThreshold).toBeDefined();
    expect(result.groups.length).toBeGreaterThanOrEqual(4);
    const topShare = Math.max(...result.groups.map((group) => group.totalCount)) / result.totalSamples;
    expect(topShare).toBeLessThan(0.6);
  });
});
