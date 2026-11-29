import type { ColorGroup, ImageFeature, PixelRegion, RleSpan } from '../../types';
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
 * `tolerance` is a true perceptual distance (0-441), not a squared distance.
 * The previous implementation compared it against `perceptualDistSq`, so the
 * default of 20 was really a distance of ~4.5 and fragmented every shaded
 * part into dozens of shards.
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
  const toleranceSq = tolerance * tolerance;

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
    ) > toleranceSq) return;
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

/**
 * Turn the auto-detected parts into the spatial regions used by the processing
 * worker. A part and a region are then the same object in the UI and in the
 * output pipeline: clicking a part on the image selects exactly the pixels the
 * worker will recolour, with no manual painting required.
 *
 * Remnant features are excluded because they aggregate every leftover pixel of
 * a colour group into scattered spans; those pixels keep the normal colour
 * lookup and the edge pipeline instead.
 */
export function buildFeatureRegions(
  features: ImageFeature[],
  width: number,
  height: number
): { regions: PixelRegion[]; labelMap: Uint32Array } {
  const pixelCount = width * height;
  const labelMap = new Uint32Array(pixelCount);
  const realFeatures = features.filter(
    (feature) => feature.groupId && !feature.id.startsWith('feature-remnant-')
  );
  if (realFeatures.length === 0) return { regions: [], labelMap };

  const featureLabels = new Int32Array(pixelCount);
  realFeatures.forEach((feature, index) => {
    for (const span of feature.spans) {
      const row = span.y * width;
      for (let x = span.x0; x <= span.x1; x++) featureLabels[row + x] = index + 1;
    }
  });

  // Antialiased pixels between two differently-coloured parts are boundary
  // pixels, not part interiors. Leaving them out of the worker's region map
  // lets the colour lookup and edge passes reconstruct them; putting them in
  // a palette-mode region turned every edge ramp into a hard blend of the
  // group targets. Boundaries between features of the *same* group stay in
  // the region, because recolouring that group is meant to cover both.
  const boundary = new Uint8Array(pixelCount);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const index = row + x;
      const label = featureLabels[index];
      if (label === 0) continue;
      const groupId = realFeatures[label - 1].groupId;
      let isBoundary = false;
      if (x > 0) {
        const neighbour = featureLabels[index - 1];
        if (neighbour === 0 || realFeatures[neighbour - 1].groupId !== groupId) isBoundary = true;
      }
      if (!isBoundary && x < width - 1) {
        const neighbour = featureLabels[index + 1];
        if (neighbour === 0 || realFeatures[neighbour - 1].groupId !== groupId) isBoundary = true;
      }
      if (!isBoundary && y > 0) {
        const neighbour = featureLabels[index - width];
        if (neighbour === 0 || realFeatures[neighbour - 1].groupId !== groupId) isBoundary = true;
      }
      if (!isBoundary && y < height - 1) {
        const neighbour = featureLabels[index + width];
        if (neighbour === 0 || realFeatures[neighbour - 1].groupId !== groupId) isBoundary = true;
      }
      if (isBoundary) boundary[index] = 1;
    }
  }

  const spansByFeature: RleSpan[][] = realFeatures.map(() => []);
  const stats = realFeatures.map(() => ({
    pixels: 0,
    minX: width,
    minY: height,
    maxX: 0,
    maxY: 0,
    sumX: 0,
    sumY: 0,
  }));

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x = 0;
    while (x < width) {
      const index = row + x;
      const label = featureLabels[index];
      if (label === 0 || boundary[index]) { x++; continue; }
      const x0 = x;
      while (x < width) {
        const next = row + x;
        if (featureLabels[next] !== label || boundary[next]) break;
        x++;
      }
      const x1 = x - 1;
      const ordinal = label - 1;
      spansByFeature[ordinal].push({ y, x0, x1 });
      const length = x1 - x0 + 1;
      const stat = stats[ordinal];
      stat.pixels += length;
      if (x0 < stat.minX) stat.minX = x0;
      if (y < stat.minY) stat.minY = y;
      if (x1 > stat.maxX) stat.maxX = x1;
      if (y > stat.maxY) stat.maxY = y;
      stat.sumX += ((x0 + x1) / 2) * length;
      stat.sumY += y * length;
    }
  }

  const regions: PixelRegion[] = [];
  for (let index = 0; index < realFeatures.length; index++) {
    const feature = realFeatures[index];
    const stat = stats[index];
    // A one-pixel-wide part can erode to nothing; keep its full spans in that
    // case rather than dropping it from the UI and output.
    const spans = stat.pixels > 0 ? spansByFeature[index] : feature.spans;
    const region: PixelRegion = {
      id: `region-${feature.id}`,
      label: index + 1,
      colorGroupId: feature.groupId!,
      memberHex: feature.meanHex,
      bbox: stat.pixels > 0
        ? { x0: stat.minX, y0: stat.minY, x1: stat.maxX, y1: stat.maxY }
        : { ...feature.bbox },
      pixelCount: stat.pixels > 0 ? stat.pixels : feature.pixelCount,
      centroid: stat.pixels > 0
        ? { x: Math.round(stat.sumX / stat.pixels), y: Math.round(stat.sumY / stat.pixels) }
        : { ...feature.centroid },
      spans,
    };
    regions.push(region);
    for (const span of spans) {
      const row = span.y * width;
      for (let x = span.x0; x <= span.x1; x++) labelMap[row + x] = region.label;
    }
  }

  return { regions, labelMap };
}

const isRemnantFeature = (feature: ImageFeature): boolean =>
  feature.id.startsWith('feature-remnant-');

const FEATURE_MERGE_BOUNDARY = 24;
const FEATURE_MERGE_MEAN_DISTANCE = 30;
const FEATURE_MERGE_MIN_SHARED = 8;

/**
 * Join adjacent fragments of the same colour group when the boundary between
 * them is soft. Region growing leaves shading bands as separate parts; on the
 * wavy Union Jack the red diagonals used to be dozens of pieces even though
 * their boundaries differ by only a few RGB units. Strong edges (hair against
 * a same-coloured background, for example) stay separate so one click still
 * selects the object the user sees.
 *
 * Remnant features are kept out of the merge: they aggregate scattered
 * leftovers, and folding them into a real part would make that part select
 * pixels all over the image.
 */
export function mergeFeatureFragments(
  imageData: ImageData,
  features: ImageFeature[]
): ImageFeature[] {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  const realIndices = features
    .map((feature, index) => (isRemnantFeature(feature) ? -1 : index))
    .filter((index) => index >= 0);
  if (realIndices.length < 2) return features;

  const labelMap = new Int32Array(pixelCount).fill(-1);
  for (const index of realIndices) {
    for (const span of features[index].spans) {
      const row = span.y * width;
      for (let x = span.x0; x <= span.x1; x++) labelMap[row + x] = index;
    }
  }

  interface PairStat { count: number; diff: number }
  const pairs = new Map<number, PairStat>();
  const pairKey = (a: number, b: number) => (a < b ? a * 1_000_000 + b : b * 1_000_000 + a);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const a = labelMap[row + x];
      if (a < 0) continue;
      const oa = (row + x) * 4;
      const neighbours: number[] = [];
      if (x + 1 < width) neighbours.push(row + x + 1);
      if (y + 1 < height) neighbours.push(row + width + x);
      for (const neighbour of neighbours) {
        const b = labelMap[neighbour];
        if (b < 0 || b === a) continue;
        const ga = features[a].groupId;
        if (!ga || ga !== features[b].groupId) continue;
        const ob = neighbour * 4;
        const diff =
          Math.abs(data[oa] - data[ob]) +
          Math.abs(data[oa + 1] - data[ob + 1]) +
          Math.abs(data[oa + 2] - data[ob + 2]);
        const key = pairKey(a, b);
        const stat = pairs.get(key) ?? { count: 0, diff: 0 };
        stat.count++;
        stat.diff += diff;
        pairs.set(key, stat);
      }
    }
  }

  const parent = features.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };

  for (const [key, stat] of pairs) {
    if (stat.count < FEATURE_MERGE_MIN_SHARED) continue;
    if (stat.diff / stat.count > FEATURE_MERGE_BOUNDARY) continue;
    const a = Math.floor(key / 1_000_000);
    const b = key % 1_000_000;
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) continue;
    const rgbA = hexToRgb(features[rootA].meanHex);
    const rgbB = hexToRgb(features[rootB].meanHex);
    if (!rgbA || !rgbB) continue;
    if (perceptualDistSq(rgbA.r, rgbA.g, rgbA.b, rgbB.r, rgbB.g, rgbB.b) >
      FEATURE_MERGE_MEAN_DISTANCE * FEATURE_MERGE_MEAN_DISTANCE) continue;
    parent[rootB] = rootA;
  }

  const rootSeeds: number[] = [];
  const rootToIndex = new Map<number, number>();
  for (const index of realIndices) {
    const root = find(index);
    if (!rootToIndex.has(root)) {
      rootToIndex.set(root, rootSeeds.length);
      rootSeeds.push(root);
    }
  }

  const mergedLabels = new Int32Array(pixelCount).fill(-1);
  for (let i = 0; i < pixelCount; i++) {
    const label = labelMap[i];
    if (label < 0) continue;
    const root = rootToIndex.get(find(label));
    if (root !== undefined) mergedLabels[i] = root;
  }

  const merged: ImageFeature[] = rootSeeds.map((root, index) => ({
    ...features[root],
    id: `feature-${index + 1}`,
    spans: [],
    bbox: { x0: width, y0: height, x1: 0, y1: 0 },
    centroid: { x: 0, y: 0 },
    pixelCount: 0,
    meanHex: '#000000',
    touchesBorder: false,
    area: 'centre',
  }));
  const sums = merged.map(() => ({ x: 0, y: 0, r: 0, g: 0, b: 0 }));

  // Rebuild spans and exact means from the merged labels in one row scan.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x = 0;
    while (x < width) {
      const index = mergedLabels[row + x];
      if (index < 0) { x++; continue; }
      const x0 = x;
      while (x < width && mergedLabels[row + x] === index) x++;
      const x1 = x - 1;
      const feature = merged[index];
      feature.spans.push({ y, x0, x1 });
      const bbox = feature.bbox;
      if (x0 < bbox.x0) bbox.x0 = x0;
      if (y < bbox.y0) bbox.y0 = y;
      if (x1 > bbox.x1) bbox.x1 = x1;
      if (y > bbox.y1) bbox.y1 = y;
      const length = x1 - x0 + 1;
      const sum = sums[index];
      sum.x += ((x0 + x1) / 2) * length;
      sum.y += y * length;
      feature.pixelCount += length;
      for (let px = x0; px <= x1; px++) {
        const offset = (row + px) * 4;
        sum.r += data[offset];
        sum.g += data[offset + 1];
        sum.b += data[offset + 2];
      }
    }
  }

  for (let index = 0; index < merged.length; index++) {
    const feature = merged[index];
    const sum = sums[index];
    if (feature.pixelCount === 0) continue;
    feature.centroid = {
      x: Math.round(sum.x / feature.pixelCount),
      y: Math.round(sum.y / feature.pixelCount),
    };
    feature.meanHex = rgbToHex(
      sum.r / feature.pixelCount,
      sum.g / feature.pixelCount,
      sum.b / feature.pixelCount
    );
    feature.touchesBorder = feature.bbox.x0 === 0 || feature.bbox.y0 === 0
      || feature.bbox.x1 === width - 1 || feature.bbox.y1 === height - 1;
    const relativeY = feature.centroid.y / Math.max(1, height - 1);
    feature.area = relativeY < 0.25 ? 'top' : relativeY < 0.45 ? 'upper'
      : relativeY < 0.7 ? 'centre' : relativeY < 0.88 ? 'lower' : 'bottom';
  }

  return [...merged.filter((feature) => feature.pixelCount > 0), ...features.filter(isRemnantFeature)];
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
