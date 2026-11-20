import { describe, expect, it } from 'vitest';
import { extractColorGroups, groupColorInstances } from '../../../utils/colorUtils';

function makeImageData(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number]
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return new ImageData(data, width, height);
}

describe('raster color extraction', () => {
  it('groups flat color regions and reports sample counts', () => {
    const image = makeImageData(4, 4, (x) => (x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const result = extractColorGroups(image, 45);

    expect(result.totalSamples).toBe(16);
    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((g) => g.members[0].hex).sort()).toEqual(['#0000ff', '#ff0000']);
    expect(result.groups.reduce((sum, g) => sum + g.totalCount, 0)).toBe(16);
  });

  it('ignores fully transparent pixels instead of extracting their RGB as black', () => {
    const image = makeImageData(4, 4, (x, y) => {
      if (y >= 2) return [0, 0, 0, 0]; // transparent, RGB happens to be black
      return x < 2 ? [255, 0, 0, 255] : [0, 255, 0, 255];
    });

    const result = extractColorGroups(image, 45);
    const hexes = result.groups.flatMap((g) => g.members.map((m) => m.hex));

    expect(result.totalSamples).toBe(8);
    expect(hexes).not.toContain('#000000');
    expect(hexes.sort()).toEqual(['#00ff00', '#ff0000']);
  });

  it('does not let a low-alpha halo dominate', () => {
    const image = makeImageData(4, 4, (x) => {
      if (x === 0) return [0, 0, 0, 1]; // almost invisible
      return x < 3 ? [255, 0, 0, 255] : [0, 0, 255, 255];
    });

    const result = extractColorGroups(image, 45);
    const hexes = result.groups.flatMap((g) => g.members.map((m) => m.hex));
    expect(hexes).not.toContain('#000000');
    expect(result.totalSamples).toBe(12);
  });

  it('merges perceptually close colors as the threshold rises', () => {
    const image = makeImageData(4, 4, (x) => {
      if (x === 0) return [255, 0, 0, 255];
      if (x === 1) return [250, 0, 0, 255];
      if (x === 2) return [245, 0, 0, 255];
      return [0, 0, 255, 255];
    });

    const tight = extractColorGroups(image, 1);
    const loose = extractColorGroups(image, 45);
    expect(loose.groups.length).toBeLessThanOrEqual(tight.groups.length);
  });

  it('can regroup an existing color list without re-reading the image', () => {
    const image = makeImageData(4, 4, (x) => {
      if (x === 0) return [255, 0, 0, 255];
      if (x === 1) return [250, 0, 0, 255];
      if (x === 2) return [245, 0, 0, 255];
      return [0, 0, 255, 255];
    });

    const extracted = extractColorGroups(image, 1);
    const colors = extracted.allGroups.flatMap((group) => group.members);
    const regrouped = groupColorInstances(colors, extracted.totalSamples, 45);

    expect(regrouped.totalSamples).toBe(extracted.totalSamples);
    expect(regrouped.groups.length).toBeLessThan(extracted.groups.length);
    expect(regrouped.groups.reduce((sum, group) => sum + group.totalCount, 0))
      .toBe(extracted.totalSamples);
  });

  it('uses stable group ids for the same color list', () => {
    const image = makeImageData(4, 4, (x) => (x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const extracted = extractColorGroups(image, 45);
    const colors = extracted.allGroups.flatMap((group) => group.members);
    const again = groupColorInstances(colors, extracted.totalSamples, 45);

    expect(again.groups.map((group) => group.id).sort())
      .toEqual(extracted.groups.map((group) => group.id).sort());
    expect(again.groups.every((group) => group.id.startsWith('group-'))).toBe(true);
  });
});
