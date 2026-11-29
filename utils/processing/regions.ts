import type { ColorGroup, PixelRegion, RleSpan } from '../../types';
import { hexToRgb, rgbToHex } from '../colorUtils';

export interface RegionExtraction {
  regions: PixelRegion[];
  /** Source-resolution label map: 0 = outside all regions, otherwise region label. */
  labelMap: Uint32Array;
  width: number;
  height: number;
}

const MIN_REGION_PIXELS = 12;

interface Component {
  label: number;
  /** Range inside the shared componentPixels buffer. */
  start: number;
  length: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sumX: number;
  sumY: number;
}

/**
 * Build spatial regions from colour groups.
 *
 * Every pixel is first labelled with the group of its nearest source colour,
 * then 4-connected components become regions. Tiny components are dropped so
 * antialiasing specks do not become separate editable objects; their pixels
 * fall back to the ordinary colour lookup during processing. Region ids are
 * deterministic for a given image and group set.
 */
export function extractRegions(
  imageData: ImageData,
  colorGroups: ColorGroup[]
): RegionExtraction {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  const labelMap = new Uint32Array(pixelCount);
  if (width === 0 || height === 0 || colorGroups.length === 0) {
    return { regions: [], labelMap, width, height };
  }
  // Keep the region list proportional to the image instead of producing tens
  // of thousands of 12-pixel specks on large photos. Tiny components still
  // fall back to the ordinary colour lookup.
  const minPixels = Math.min(400, Math.max(MIN_REGION_PIXELS, Math.round(pixelCount * 0.0001)));

  // Only exact member colours seed a region. Antialiased in-between pixels
  // must NOT be pulled into a region: a handful of them can connect otherwise
  // unrelated shapes into one full-image component. Those pixels keep using
  // the ordinary colour lookup and the edge pipeline instead.
  const colorToGroup = new Map<number, number>();
  colorGroups.forEach((group, groupKey) => {
    for (const member of group.members) {
      const rgb = hexToRgb(member.hex);
      if (!rgb) continue;
      colorToGroup.set((rgb.r << 16) | (rgb.g << 8) | rgb.b, groupKey);
    }
  });

  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    if (data[offset + 3] < 8) continue;
    const r = data[offset], g = data[offset + 1], b = data[offset + 2];
    const groupKey = colorToGroup.get((r << 16) | (g << 8) | b);
    if (groupKey !== undefined) labelMap[i] = groupKey + 1;
  }

  const visited = new Uint8Array(pixelCount);
  const stack = new Int32Array(pixelCount);
  // Every pixel belongs to at most one component, so one shared buffer is
  // enough. JS number arrays would cost far more memory on large images.
  const componentPixels = new Uint32Array(pixelCount);
  let writeCursor = 0;
  const components: Component[] = [];

  for (let seed = 0; seed < pixelCount; seed++) {
    const label = labelMap[seed];
    if (label === 0 || visited[seed]) continue;

    let stackSize = 0;
    stack[stackSize++] = seed;
    visited[seed] = 1;
    const start = writeCursor;
    let minX = width, minY = height, maxX = 0, maxY = 0;
    let sumX = 0, sumY = 0;

    while (stackSize > 0) {
      const index = stack[--stackSize];
      componentPixels[writeCursor++] = index;
      const x = index % width;
      const y = (index / width) | 0;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;

      if (x > 0) {
        const neighbour = index - 1;
        if (!visited[neighbour] && labelMap[neighbour] === label) { visited[neighbour] = 1; stack[stackSize++] = neighbour; }
      }
      if (x < width - 1) {
        const neighbour = index + 1;
        if (!visited[neighbour] && labelMap[neighbour] === label) { visited[neighbour] = 1; stack[stackSize++] = neighbour; }
      }
      if (y > 0) {
        const neighbour = index - width;
        if (!visited[neighbour] && labelMap[neighbour] === label) { visited[neighbour] = 1; stack[stackSize++] = neighbour; }
      }
      if (y < height - 1) {
        const neighbour = index + width;
        if (!visited[neighbour] && labelMap[neighbour] === label) { visited[neighbour] = 1; stack[stackSize++] = neighbour; }
      }
    }

    const length = writeCursor - start;
    if (length >= minPixels) {
      components.push({ label, start, length, minX, minY, maxX, maxY, sumX, sumY });
    }
  }

  components.sort((a, b) => componentPixels[a.start] - componentPixels[b.start]);
  const ordinalByGroup = new Map<number, number>();
  const regions: PixelRegion[] = components.map((component, regionIndex) => {
    const groupKey = component.label - 1;
    const ordinal = (ordinalByGroup.get(groupKey) ?? 0) + 1;
    ordinalByGroup.set(groupKey, ordinal);

    const group = colorGroups[groupKey];
    const first = componentPixels[component.start] * 4;
    const sourceHex = rgbToHex(data[first], data[first + 1], data[first + 2]);

    return {
      id: `region-${groupKey}-${ordinal}`,
      label: regionIndex + 1,
      colorGroupId: group?.id ?? '',
      memberHex: group?.representativeHex ?? sourceHex,
      bbox: { x0: component.minX, y0: component.minY, x1: component.maxX, y1: component.maxY },
      pixelCount: component.length,
      centroid: {
        x: Math.round(component.sumX / component.length),
        y: Math.round(component.sumY / component.length),
      },
      spans: buildSpans(componentPixels.subarray(component.start, component.start + component.length), width),
    };
  });

  for (let i = 0; i < pixelCount; i++) labelMap[i] = 0;
  for (let regionIndex = 0; regionIndex < components.length; regionIndex++) {
    const component = components[regionIndex];
    const label = regions[regionIndex].label ?? regionIndex + 1;
    for (let i = component.start; i < component.start + component.length; i++) {
      labelMap[componentPixels[i]] = label;
    }
  }

  return { regions, labelMap, width, height };
}

function buildSpans(pixels: Uint32Array, width: number): RleSpan[] {
  const spans: RleSpan[] = [];
  const sorted = pixels.slice().sort();
  let start = 0;
  while (start < sorted.length) {
    const y = (sorted[start] / width) | 0;
    let end = start;
    while (
      end + 1 < sorted.length &&
      ((sorted[end + 1] / width) | 0) === y &&
      sorted[end + 1] === sorted[end] + 1
    ) end++;
    spans.push({ y, x0: sorted[start] % width, x1: sorted[end] % width });
    start = end + 1;
  }
  return spans;
}

/** Rasterise region spans onto the worker's working-resolution grid. */
export function rasterizeRegions(
  regions: PixelRegion[],
  sourceWidth: number,
  sourceHeight: number,
  workingWidth: number,
  workingHeight: number
): Uint32Array {
  const map = new Uint32Array(workingWidth * workingHeight);
  for (let ordinal = 0; ordinal < regions.length; ordinal++) {
    const region = regions[ordinal];
    const label = region.label ?? ordinal + 1;
    for (const span of region.spans) {
      const y0 = Math.min(workingHeight - 1, Math.max(0, Math.floor((span.y / sourceHeight) * workingHeight)));
      const y1 = Math.min(workingHeight - 1, Math.max(y0, Math.ceil(((span.y + 1) / sourceHeight) * workingHeight) - 1));
      const x0 = Math.min(workingWidth - 1, Math.max(0, Math.floor((span.x0 / sourceWidth) * workingWidth)));
      const x1 = Math.min(workingWidth - 1, Math.max(x0, Math.ceil(((span.x1 + 1) / sourceWidth) * workingWidth) - 1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const pixel = y * workingWidth + x;
          // Spans from different regions can overlap after resolution
          // scaling; first assignment wins so the map stays deterministic.
          if (map[pixel] === 0) map[pixel] = label;
        }
      }
    }
  }
  return map;
}

/** Group spans by row for efficient interval operations. */
function spansByRow(spans: RleSpan[]): Map<number, RleSpan[]> {
  const rows = new Map<number, RleSpan[]>();
  for (const span of spans) {
    const row = rows.get(span.y);
    if (row) row.push(span);
    else rows.set(span.y, [span]);
  }
  for (const row of rows.values()) row.sort((a, b) => a.x0 - b.x0);
  return rows;
}

/** True when any pixel is covered by both span sets. */
export function spansOverlap(a: RleSpan[], b: RleSpan[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  return spansOverlapIndex(a, buildSpanIndex(b));
}

export type SpanIndex = Map<number, RleSpan[]>;

export function buildSpanIndex(spans: RleSpan[]): SpanIndex {
  return spansByRow(spans);
}

export function spansOverlapIndex(a: RleSpan[], index: SpanIndex): boolean {
  if (a.length === 0 || index.size === 0) return false;
  for (const span of a) {
    const row = index.get(span.y);
    if (!row) continue;
    for (const candidate of row) {
      if (candidate.x0 > span.x1) break;
      if (span.x0 <= candidate.x1) return true;
    }
  }
  return false;
}

/**
 * Remove `cut` from `source`, row by row. Used when a brush/detail selection
 * touches only part of a detected region: the unselected remainder must keep
 * its shape ownership instead of being deleted wholesale.
 */
export function subtractSpans(source: RleSpan[], cut: RleSpan[]): RleSpan[] {
  if (cut.length === 0) return source;
  const cutRows = spansByRow(cut);
  const result: RleSpan[] = [];

  for (const span of source) {
    const row = cutRows.get(span.y);
    if (!row) {
      result.push(span);
      continue;
    }
    let cursor = span.x0;
    for (const candidate of row) {
      if (candidate.x1 < cursor) continue;
      if (candidate.x0 > span.x1) break;
      if (candidate.x0 > cursor) {
        result.push({ y: span.y, x0: cursor, x1: Math.min(span.x1, candidate.x0 - 1) });
      }
      cursor = Math.max(cursor, candidate.x1 + 1);
      if (cursor > span.x1) break;
    }
    if (cursor <= span.x1) result.push({ y: span.y, x0: cursor, x1: span.x1 });
  }

  result.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  return result;
}

export interface SpanSummary {
  bbox: { x0: number; y0: number; x1: number; y1: number };
  centroid: { x: number; y: number };
  pixelCount: number;
}

/** Bounding box, pixel-weighted centroid and count for a set of spans. */
export function summarizeSpans(spans: RleSpan[]): SpanSummary {
  if (spans.length === 0) {
    return { bbox: { x0: 0, y0: 0, x1: 0, y1: 0 }, centroid: { x: 0, y: 0 }, pixelCount: 0 };
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let sumX = 0, sumY = 0, count = 0;
  for (const span of spans) {
    const length = span.x1 - span.x0 + 1;
    if (span.x0 < x0) x0 = span.x0;
    if (span.x1 > x1) x1 = span.x1;
    if (span.y < y0) y0 = span.y;
    if (span.y > y1) y1 = span.y;
    sumX += ((span.x0 + span.x1) / 2) * length;
    sumY += span.y * length;
    count += length;
  }
  return {
    bbox: { x0, y0, x1, y1 },
    centroid: { x: Math.round(sumX / count), y: Math.round(sumY / count) },
    pixelCount: count,
  };
}
