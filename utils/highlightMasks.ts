import type { ColorGroup } from '../types';
import { hexToRgb, rgbToHex } from './colorUtils';

/**
 * Build a native RGBA Uint32 key from components. This matches the layout of
 * `new Uint32Array(imageData.data.buffer)`, unlike the RGB-only pack used by
 * the palette index.
 */
export function rgbaKey(r: number, g: number, b: number, a = 255): number {
  const buffer = new ArrayBuffer(4);
  const bytes = new Uint8ClampedArray(buffer);
  bytes[0] = r;
  bytes[1] = g;
  bytes[2] = b;
  bytes[3] = a;
  return new Uint32Array(buffer)[0];
}

export interface HighlightMasks {
  /** Pixel indices belonging to each color group. */
  groupIndices: Uint32Array[];
  /** Exact member color key -> group index. */
  colorToGroup: Map<number, number>;
}

/**
 * Precompute which pixels belong to each color group. The overlay can then
 * punch holes by iterating only the matching pixels instead of scanning the
 * entire image on every hover.
 */
export function buildHighlightMasks(
  sourceData: Uint32Array,
  colorGroups: ColorGroup[]
): HighlightMasks {
  const colorToGroup = new Map<number, number>();
  colorGroups.forEach((group, groupIndex) => {
    for (const member of group.members) {
      const rgb = hexToRgb(member.hex);
      if (!rgb) continue;
      colorToGroup.set(rgbaKey(rgb.r, rgb.g, rgb.b), groupIndex);
    }
  });

  // Dense 32³ lookup avoids a Map lookup per pixel. A cell holding more than
  // one member colour is marked ambiguous and falls back to the exact Map.
  const cellLut = new Int32Array(32 * 32 * 32).fill(-1);
  const cellColor = new Uint32Array(32 * 32 * 32);
  for (const [color, groupIndex] of colorToGroup) {
    const cell = ((color >>> 3) & 31) << 10 | ((color >>> 11) & 31) << 5 | ((color >>> 19) & 31);
    if (cellLut[cell] === -1) {
      cellLut[cell] = groupIndex;
      cellColor[cell] = color;
    } else if (cellColor[cell] !== color) {
      cellLut[cell] = -2;
    }
  }

  const buckets: number[][] = colorGroups.map(() => []);
  for (let index = 0; index < sourceData.length; index++) {
    const color = sourceData[index];
    const cell = ((color >>> 3) & 31) << 10 | ((color >>> 11) & 31) << 5 | ((color >>> 19) & 31);
    const cellGroup = cellLut[cell];
    const groupIndex = cellGroup === -2
      ? colorToGroup.get(color)
      : cellGroup >= 0 && cellColor[cell] === color
        ? cellGroup
        : undefined;
    if (groupIndex !== undefined) buckets[groupIndex].push(index);
  }

  return {
    groupIndices: buckets.map((bucket) => Uint32Array.from(bucket)),
    colorToGroup,
  };
}

/**
 * Create an O(1) pixel reader over cached RGBA data for the magnifier.
 */
export function createPixelHexReader(sourceData: Uint32Array): (index: number) => string {
  const bytes = new Uint8ClampedArray(
    sourceData.buffer,
    sourceData.byteOffset,
    sourceData.byteLength
  );
  return (index: number) => {
    const offset = index * 4;
    return rgbToHex(bytes[offset], bytes[offset + 1], bytes[offset + 2]);
  };
}
