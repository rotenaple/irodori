import type { ColorGroup, ImageFeature, RleSpan } from '../../types';
import { hexToRgb, rgbToHex } from '../colorUtils';
import { buildNearestColorLut, lookupNearestColor } from './nearestColorLut';
import { perceptualDistSq } from './distance';

export interface FeatureExtraction {
  features: ImageFeature[];
  /** Optional source-resolution pixel -> feature ordinal + 1 map. */
  labelMap?: Uint32Array;
}

interface Region {
  label: number;
  start: number;
  length: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sumX: number;
  sumY: number;
  sumR: number;
  sumG: number;
  sumB: number;
}

/**
 * Segment an image into colour-and-space features using colour-tolerance
 * region growing. Highlight and shadow pixels of one part stay together,
 * giving a small set of meaningful parts rather than thousands of specks.
 *
 * Uses shared typed buffers (never per-component JS arrays) so it also works
 * on multi-megapixel images without exhausting memory.
 */
export function extractFeatures(
  imageData: ImageData,
  tolerance = 20,
  minPixels = 60
): FeatureExtraction {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  // Working labels must be 32-bit: on large images the seed counter easily
  // exceeds 65535, which would wrap in a 16-bit array and make the flood fill
  // revisit pixels forever. The returned map is 32-bit for the same reason.
  const workingLabels = new Uint32Array(pixelCount);
  if (pixelCount === 0) return { features: [] };

  const stack = new Int32Array(pixelCount);
  const componentPixels = new Uint32Array(pixelCount);
  let writeCursor = 0;
  const regions: Region[] = [];
  let label = 0;
  let stackSize = 0;

  // Single closure per extraction instead of one per popped pixel.
  const pushNeighbour = (neighbour: number, sr: number, sg: number, sb: number, nextLabel: number) => {
    if (workingLabels[neighbour] !== 0) return;
    const neighbourOffset = neighbour * 4;
    if (data[neighbourOffset + 3] < 8) return;
    if (perceptualDistSq(
      data[neighbourOffset], data[neighbourOffset + 1], data[neighbourOffset + 2],
      sr, sg, sb
    ) > tolerance) return;
    workingLabels[neighbour] = nextLabel;
    stack[stackSize++] = neighbour;
  };

  for (let seed = 0; seed < pixelCount; seed++) {
    if (workingLabels[seed] !== 0) continue;
    label++;
    const seedOffset = seed * 4;
    if (data[seedOffset + 3] < 8) continue;
    const sr = data[seedOffset], sg = data[seedOffset + 1], sb = data[seedOffset + 2];

    stackSize = 0;
    stack[stackSize++] = seed;
    workingLabels[seed] = label;
    const start = writeCursor;
    let minX = width, minY = height, maxX = 0, maxY = 0;
    let sumX = 0, sumY = 0, sumR = 0, sumG = 0, sumB = 0;

    while (stackSize > 0) {
      const index = stack[--stackSize];
      componentPixels[writeCursor++] = index;
      const x = index % width;
      const y = (index / width) | 0;
      const offset = index * 4;
      sumX += x;
      sumY += y;
      sumR += data[offset];
      sumG += data[offset + 1];
      sumB += data[offset + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      if (x > 0) pushNeighbour(index - 1, sr, sg, sb, label);
      if (x < width - 1) pushNeighbour(index + 1, sr, sg, sb, label);
      if (y > 0) pushNeighbour(index - width, sr, sg, sb, label);
      if (y < height - 1) pushNeighbour(index + width, sr, sg, sb, label);
    }

    const length = writeCursor - start;
    if (length >= minPixels) {
      regions.push({ label, start, length, minX, minY, maxX, maxY, sumX, sumY, sumR, sumG, sumB });
    } else {
      for (let i = start; i < writeCursor; i++) workingLabels[componentPixels[i]] = 0;
      writeCursor = start;
    }
  }

  const features: ImageFeature[] = [];
  for (const region of regions) {
    const centroidX = Math.round(region.sumX / region.length);
    const centroidY = Math.round(region.sumY / region.length);
    const relativeY = centroidY / Math.max(1, height - 1);
    features.push({
      id: `feature-${features.length + 1}`,
      spans: buildSpans(componentPixels.subarray(region.start, region.start + region.length), width),
      bbox: { x0: region.minX, y0: region.minY, x1: region.maxX, y1: region.maxY },
      centroid: { x: centroidX, y: centroidY },
      pixelCount: region.length,
      meanHex: rgbToHex(region.sumR / region.length, region.sumG / region.length, region.sumB / region.length),
      touchesBorder: region.minX === 0 || region.minY === 0 || region.maxX === width - 1 || region.maxY === height - 1,
      area: relativeY < 0.25 ? 'top' : relativeY < 0.45 ? 'upper'
        : relativeY < 0.7 ? 'centre' : relativeY < 0.88 ? 'lower' : 'bottom',
    });
  }

  return { features };
}

/**
 * Attach pixels no feature claimed to their nearest colour group, so every
 * pixel stays selectable and recolourable.
 */
export function addRemnantFeatures(
  imageData: ImageData,
  groups: ColorGroup[],
  features: ImageFeature[]
): ImageFeature[] {
  const { width, height, data } = imageData;
  const covered = new Uint8Array(width * height);
  for (const feature of features) {
    for (const span of feature.spans) {
      for (let x = span.x0; x <= span.x1; x++) covered[span.y * width + x] = 1;
    }
  }
  if (groups.length === 0) return features;

  const representatives = groups.map((group) =>
    hexToRgb(group.representativeHex ?? group.members[0]?.hex ?? '#808080') ?? { r: 128, g: 128, b: 128 }
  );
  // A quantised nearest-group LUT keeps the remnant pass O(pixels) instead of
  // one k-d-tree query per unclaimed pixel (which cost ~11 s on a 4 MP photo).
  const nearestGroupLut = buildNearestColorLut(
    representatives.map((rgb, index) => ({ ...rgb, hex: '#808080', id: String(index) }))
  );

  const spansByGroup: RleSpan[][] = groups.map(() => []);
  const minXByGroup = groups.map(() => width);
  const minYByGroup = groups.map(() => height);
  const maxXByGroup = groups.map(() => 0);
  const maxYByGroup = groups.map(() => 0);
  const sumXByGroup = groups.map(() => 0);
  const sumYByGroup = groups.map(() => 0);
  const countByGroup = groups.map(() => 0);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x = 0;
    while (x < width) {
      const index = row + x;
      const offset = index * 4;
      if (covered[index] || data[offset + 3] < 8) { x++; continue; }
      const groupIndex = lookupNearestColor(nearestGroupLut, data[offset], data[offset + 1], data[offset + 2]);
      if (groupIndex >= groups.length) { x++; continue; }
      const x0 = x;
      while (x < width) {
        const next = row + x;
        const nextOffset = next * 4;
        if (covered[next] || data[nextOffset + 3] < 8) break;
        const candidate = lookupNearestColor(nearestGroupLut, data[nextOffset], data[nextOffset + 1], data[nextOffset + 2]);
        if (candidate !== groupIndex) break;
        x++;
      }
      const x1 = x - 1;
      const length = x1 - x0 + 1;
      spansByGroup[groupIndex].push({ y, x0, x1 });
      countByGroup[groupIndex] += length;
      sumXByGroup[groupIndex] += ((x0 + x1) / 2) * length;
      sumYByGroup[groupIndex] += y * length;
      minXByGroup[groupIndex] = Math.min(minXByGroup[groupIndex], x0);
      maxXByGroup[groupIndex] = Math.max(maxXByGroup[groupIndex], x1);
      minYByGroup[groupIndex] = Math.min(minYByGroup[groupIndex], y);
      maxYByGroup[groupIndex] = Math.max(maxYByGroup[groupIndex], y);
    }
  }

  const result = [...features];
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    if (countByGroup[groupIndex] === 0) continue;
    const group = groups[groupIndex];
    const centroidY = Math.round(sumYByGroup[groupIndex] / countByGroup[groupIndex]);
    const relativeY = centroidY / Math.max(1, height - 1);
    result.push({
      id: `feature-remnant-${group.id}`,
      groupId: group.id,
      spans: spansByGroup[groupIndex],
      bbox: {
        x0: minXByGroup[groupIndex], y0: minYByGroup[groupIndex],
        x1: maxXByGroup[groupIndex], y1: maxYByGroup[groupIndex],
      },
      centroid: {
        x: Math.round(sumXByGroup[groupIndex] / countByGroup[groupIndex]),
        y: centroidY,
      },
      pixelCount: countByGroup[groupIndex],
      meanHex: group.representativeHex ?? group.members[0]?.hex ?? '#808080',
      touchesBorder: minXByGroup[groupIndex] === 0 || minYByGroup[groupIndex] === 0
        || maxXByGroup[groupIndex] === width - 1 || maxYByGroup[groupIndex] === height - 1,
      area: relativeY < 0.25 ? 'top' : relativeY < 0.45 ? 'upper'
        : relativeY < 0.7 ? 'centre' : relativeY < 0.88 ? 'lower' : 'bottom',
    });
  }
  return result;
}

function buildSpans(pixels: Uint32Array, width: number): RleSpan[] {
  const spans: RleSpan[] = [];
  const sorted = pixels.slice().sort();
  let start = 0;
  while (start < sorted.length) {
    const y = (sorted[start] / width) | 0;
    let end = start;
    while (end + 1 < sorted.length && ((sorted[end + 1] / width) | 0) === y && sorted[end + 1] === sorted[end] + 1) end++;
    spans.push({ y, x0: sorted[start] % width, x1: sorted[end] % width });
    start = end + 1;
  }
  return spans;
}
