import { describe, expect, it } from 'vitest';
import {
  buildSpanIndex,
  extractRegions,
  rasterizeRegions,
  spansOverlapIndex,
  subtractSpans,
  summarizeSpans,
} from '../../../utils/processing/regions';
import type { ColorGroup, PixelRegion, RleSpan } from '../../../types';

function image(width: number, height: number): ImageData {
  return new ImageData(width, height);
}

function fill(data: Uint8ClampedArray, x: number, y: number, width: number, r: number, g: number, b: number) {
  const offset = (y * width + x) * 4;
  data[offset] = r;
  data[offset + 1] = g;
  data[offset + 2] = b;
  data[offset + 3] = 255;
}

const redGroup = (id: string): ColorGroup => ({
  id,
  members: [{ hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 1 }],
  totalCount: 1,
  representativeHex: '#ff0000',
  baseHue: 0,
});

describe('spatial regions', () => {
  it('splits disconnected areas of the same colour into separate regions', () => {
    const img = image(20, 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) fill(img.data, x, y, 20, 255, 0, 0);
      for (let x = 16; x < 20; x++) fill(img.data, x, y, 20, 255, 0, 0);
    }

    // One colour group, but two spatially separated blocks: the colour-only
    // model sees one group, the spatial model sees two editable regions.
    const result = extractRegions(img, [redGroup('red')]);
    expect(result.regions).toHaveLength(2);
    expect(result.regions.every((r) => r.colorGroupId === 'red')).toBe(true);
    expect(result.regions.every((r) => r.pixelCount >= 12)).toBe(true);
  });

  it('is deterministic and records correct bounding boxes and spans', () => {
    const img = image(10, 6);
    for (let y = 1; y <= 3; y++) {
      for (let x = 2; x <= 5; x++) fill(img.data, x, y, 10, 255, 0, 0);
    }

    const first = extractRegions(img, [redGroup('red')]);
    const second = extractRegions(img, [redGroup('red')]);
    expect(first.regions.map((r) => r.id)).toEqual(second.regions.map((r) => r.id));

    const region = first.regions[0];
    expect(region.bbox).toEqual({ x0: 2, y0: 1, x1: 5, y1: 3 });
    expect(region.pixelCount).toBe(12);
    expect(region.spans).toHaveLength(3);
    expect(region.spans[0]).toEqual({ y: 1, x0: 2, x1: 5 });
    expect(region.centroid).toEqual({ x: 4, y: 2 });
  });

  it('drops tiny specks so they fall back to colour lookup', () => {
    const img = image(20, 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 6; x++) fill(img.data, x, y, 20, 255, 0, 0);
    }
    fill(img.data, 18, 1, 20, 255, 0, 0); // isolated 1px speck

    const result = extractRegions(img, [redGroup('red')]);
    expect(result.regions).toHaveLength(1);
    expect(result.labelMap[1 * 20 + 18]).toBe(0);
  });

  it('rasterises spans onto a smaller working grid', () => {
    const region = {
      id: 'r',
      colorGroupId: 'g',
      memberHex: '#ff0000',
      bbox: { x0: 0, y0: 0, x1: 7, y1: 1 },
      pixelCount: 16,
      centroid: { x: 3, y: 0 },
      spans: [
        { y: 0, x0: 0, x1: 7 },
        { y: 1, x0: 0, x1: 7 },
      ],
    };
    const map = rasterizeRegions([region], 8, 2, 4, 1);
    expect(Array.from(map)).toEqual([1, 1, 1, 1]);
  });

  it('assigns stable labels that survive array reordering', () => {
    const img = image(12, 4);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) fill(img.data, x, y, 12, 255, 0, 0);
      for (let x = 8; x < 12; x++) fill(img.data, x, y, 12, 0, 0, 255);
    }
    const result = extractRegions(img, [redGroup('red'), {
      id: 'blue',
      members: [{ hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 1 }],
      totalCount: 1,
      representativeHex: '#0000ff',
      baseHue: 0,
    }]);
    expect(result.regions.map((region) => region.label)).toEqual([1, 2]);
    const red = result.regions.find((region) => region.colorGroupId === 'red')!;
    const blue = result.regions.find((region) => region.colorGroupId === 'blue')!;
    expect(result.labelMap[0]).toBe(red.label);
    expect(result.labelMap[11]).toBe(blue.label);

    // Rasterising a reordered / relabelled array must use the region labels,
    // not the array position.
    const relabelled: PixelRegion[] = [{ ...blue, label: 10 }, { ...red, label: 20 }];
    const map = rasterizeRegions(relabelled, 12, 4, 12, 4);
    expect(map[0]).toBe(20);
    expect(map[11]).toBe(10);
  });

  it('subtracts only the selected part of a region', () => {
    const source: RleSpan[] = [
      { y: 0, x0: 0, x1: 9 },
      { y: 1, x0: 0, x1: 9 },
    ];
    const cut: RleSpan[] = [{ y: 0, x0: 2, x1: 4 }];
    expect(subtractSpans(source, cut)).toEqual([
      { y: 0, x0: 0, x1: 1 },
      { y: 0, x0: 5, x1: 9 },
      { y: 1, x0: 0, x1: 9 },
    ]);
    expect(subtractSpans(source, [{ y: 0, x0: 0, x1: 9 }, { y: 1, x0: 0, x1: 9 }])).toEqual([]);
    expect(spansOverlapIndex(source, buildSpanIndex([{ y: 1, x0: 4, x1: 5 }]))).toBe(true);
    expect(spansOverlapIndex(source, buildSpanIndex([{ y: 2, x0: 0, x1: 9 }]))).toBe(false);
  });

  it('summarises spans with a pixel-weighted centroid', () => {
    const summary = summarizeSpans([
      { y: 0, x0: 0, x1: 9 },   // 10 px at x=4.5
      { y: 2, x0: 0, x1: 0 },   // 1 px at x=0
    ]);
    expect(summary).toEqual({
      bbox: { x0: 0, y0: 0, x1: 9, y1: 2 },
      centroid: { x: 4, y: 0 },
      pixelCount: 11,
    });
  });
});
