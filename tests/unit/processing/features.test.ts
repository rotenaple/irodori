import { describe, expect, it } from 'vitest';
import { addRemnantFeatures, buildFeatureRegions, extractFeatures, mergeFeatureFragments } from '../../../utils/processing/features';
import type { ColorGroup, ImageFeature, RleSpan } from '../../../types';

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

  it('treats tolerance as a perceptual distance, not a squared distance', () => {
    const width = 30, height = 4;
    const data = new Uint8ClampedArray(width * height * 4);
    // 10-channel steps: distance 10 between A/B, 100 between B/C.
    paint(data, width, 0, 0, 10, height, 100, 100, 100);
    paint(data, width, 10, 0, 10, height, 110, 110, 110);
    paint(data, width, 20, 0, 10, height, 200, 200, 200);
    const image = { data, width, height } as ImageData;

    // A tolerance of 20 must merge the 10-unit step and keep the 100-unit one.
    expect(extractFeatures(image, 20, 4).features).toHaveLength(2);
    // A tolerance of 5 must keep all three bands apart.
    expect(extractFeatures(image, 5, 4).features).toHaveLength(3);
  });

  it('turns detected parts into worker regions and skips remnants', () => {
    const width = 30, height = 4;
    const data = new Uint8ClampedArray(width * height * 4);
    paint(data, width, 0, 0, 15, height, 255, 0, 0);
    paint(data, width, 15, 0, 15, height, 0, 0, 255);
    const image = { data, width, height } as ImageData;
    const features = extractFeatures(image, 20, 4).features;
    features[0].groupId = 'red';
    features[1].groupId = 'blue';
    const remnant: ImageFeature = {
      ...features[1],
      id: 'feature-remnant-red',
      groupId: 'red',
    };

    const { regions, labelMap } = buildFeatureRegions([...features, remnant], width, height);
    expect(regions).toHaveLength(2);
    expect(regions[0].id).toBe(`region-${features[0].id}`);
    expect(regions[0].colorGroupId).toBe('red');
    // The antialiased boundary pixel against the blue group is left to the
    // colour/edge pipeline, so each core is one pixel narrower.
    expect(regions[0].pixelCount).toBe(14 * height);
    expect(regions[0].spans[0]).toEqual({ y: 0, x0: 0, x1: 13 });
    expect(regions[0].label).toBe(1);

    // Every core pixel maps to its region label; boundary and remnant pixels
    // are unlabelled.
    expect(labelMap[0]).toBe(1);
    expect(labelMap[14]).toBe(0);
    expect(labelMap[15]).toBe(0);
    expect(labelMap[16]).toBe(2);
    expect(labelMap.filter((label) => label !== 0)).toHaveLength(28 * height);
  });

  it('merges soft same-group fragments but keeps strong or cross-group boundaries', () => {
    const width = 40, height = 10;
    const makeImage = (left: number, right: number) => {
      const data = new Uint8ClampedArray(width * height * 4);
      paint(data, width, 0, 0, 20, height, left, left, left);
      paint(data, width, 20, 0, 20, height, right, right, right);
      return { data, width, height } as ImageData;
    };
    const makeFeature = (id: string, x0: number, x1: number, hex: string, groupId: string): ImageFeature => {
      const spans: RleSpan[] = [];
      for (let y = 0; y < height; y++) spans.push({ y, x0, x1 });
      return {
        id,
        groupId,
        spans,
        bbox: { x0, y0: 0, x1, y1: height - 1 },
        centroid: { x: Math.round((x0 + x1) / 2), y: 4 },
        pixelCount: (x1 - x0 + 1) * height,
        meanHex: hex,
        touchesBorder: false,
        area: 'centre',
      };
    };

    // 4-channel-unit boundary: soft, same group -> one part.
    const soft = makeImage(176, 180);
    const merged = mergeFeatureFragments(soft, [
      makeFeature('feature-1', 0, 19, '#b0b0b0', 'g1'),
      makeFeature('feature-2', 20, 39, '#b4b4b4', 'g1'),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('feature-1');
    expect(merged[0].pixelCount).toBe(width * height);
    expect(merged[0].meanHex).toBe('#b2b2b2');
    expect(merged[0].spans).toHaveLength(height);
    expect(merged[0].spans[0]).toEqual({ y: 0, x0: 0, x1: 39 });

    // 48-channel-unit boundary: strong edge, same group -> still separate.
    const strong = makeImage(128, 176);
    expect(mergeFeatureFragments(strong, [
      makeFeature('feature-1', 0, 19, '#808080', 'g1'),
      makeFeature('feature-2', 20, 39, '#b0b0b0', 'g1'),
    ])).toHaveLength(2);

    // Soft boundary but different colour groups -> stay separate.
    expect(mergeFeatureFragments(soft, [
      makeFeature('feature-1', 0, 19, '#b0b0b0', 'g1'),
      makeFeature('feature-2', 20, 39, '#b4b4b4', 'g2'),
    ])).toHaveLength(2);
  });

  it('keeps remnant features out of the merge', () => {
    const width = 40, height = 12;
    const data = new Uint8ClampedArray(width * height * 4);
    paint(data, width, 0, 0, 20, height, 176, 176, 176);
    paint(data, width, 20, 0, 20, height, 180, 180, 180);
    const image = { data, width, height } as ImageData;
    const spans = (x0: number, x1: number): RleSpan[] =>
      Array.from({ length: height }, (_, y) => ({ y, x0, x1 }));
    const base = {
      bbox: { x0: 0, y0: 0, x1: width - 1, y1: height - 1 },
      centroid: { x: 20, y: 2 },
      pixelCount: 20 * height,
      touchesBorder: false,
      area: 'centre' as const,
    };
    const remnant: ImageFeature = {
      ...base,
      id: 'feature-remnant-g1',
      groupId: 'g1',
      spans: spans(20, 39),
      meanHex: '#b4b4b4',
    };
    const merged = mergeFeatureFragments(image, [
      { ...base, id: 'feature-1', groupId: 'g1', spans: spans(0, 19), meanHex: '#b0b0b0' },
      { ...base, id: 'feature-2', groupId: 'g1', spans: spans(20, 39), meanHex: '#b4b4b4' },
      remnant,
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.at(-1)).toBe(remnant);
    expect(merged[0].pixelCount).toBe(width * height);
  });

  it('keeps each merged root\'s own group when roots are not contiguous', () => {
    const width = 30, height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    paint(data, width, 0, 0, 10, height, 176, 176, 176);
    paint(data, width, 10, 0, 10, height, 180, 180, 180);
    paint(data, width, 20, 0, 5, height, 0, 0, 255);
    paint(data, width, 25, 0, 5, height, 0, 255, 0);
    const image = { data, width, height } as ImageData;
    const make = (id: string, x0: number, x1: number, hex: string, groupId: string): ImageFeature => {
      const spans: RleSpan[] = Array.from({ length: height }, (_, y) => ({ y, x0, x1 }));
      return {
        id,
        groupId,
        spans,
        bbox: { x0, y0: 0, x1, y1: height - 1 },
        centroid: { x: Math.round((x0 + x1) / 2), y: 4 },
        pixelCount: (x1 - x0 + 1) * height,
        meanHex: hex,
        touchesBorder: false,
        area: 'centre',
      };
    };

    // Features 0 and 1 merge; 2 and 3 stay separate. The compact root list is
    // [grey root, blue root, green root], but the blue root's seed is feature
    // index 2, not 1. Reusing that seed verbatim gave the blue pixels the grey
    // group, which sent whole blue diagonals of the wavy flag to the wrong
    // colour.
    const merged = mergeFeatureFragments(image, [
      make('feature-1', 0, 9, '#b0b0b0', 'grey'),
      make('feature-2', 10, 19, '#b4b4b4', 'grey'),
      make('feature-3', 20, 24, '#0000ff', 'blue'),
      make('feature-4', 25, 29, '#00ff00', 'green'),
    ]);

    expect(merged).toHaveLength(3);
    expect(merged[0].groupId).toBe('grey');
    expect(merged[0].pixelCount).toBe(20 * height);
    expect(merged[1].groupId).toBe('blue');
    expect(merged[1].meanHex).toBe('#0000ff');
    expect(merged[1].pixelCount).toBe(5 * height);
    expect(merged[2].groupId).toBe('green');
    expect(merged[2].meanHex).toBe('#00ff00');
  });
});

function imageFromBorder(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  paint(data, width, 0, 0, width, 2, 10, 10, 10);
  paint(data, width, 0, 2, width, height - 2, 250, 250, 250);
  return { data, width, height } as ImageData;
}
