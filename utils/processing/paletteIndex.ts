import type { ColorGroup, PaletteColor } from '../../types';
import { hexToRgb } from '../colorUtils';
import { ColorKdTree } from './colorKdTree';

export const packRgb = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

export interface PaletteIndex {
  paletteSize: number;
  groupCount: number;
  /** Palette index -> group index, or -1 when the entry is not part of a group. */
  paletteToGroup: Int32Array;
  /** Palette index -> compact key used by the edge/reconstruction passes. */
  paletteToGroupKey: Int32Array;
  /** Compact group key -> a representative palette index. */
  groupKeyToPaletteIdx: Int32Array;
  /** Exact source color -> palette index. */
  colorToPaletteIdx: Map<number, number>;
  /** Compact group key -> original RGB, used for edge decisions. */
  colorR: Uint8Array;
  colorG: Uint8Array;
  colorB: Uint8Array;
  /** Palette index -> original RGB, for member-level edge matching. */
  paletteR: Uint8Array;
  paletteG: Uint8Array;
  paletteB: Uint8Array;
  /** Compact group key -> palette indices belonging to that group. */
  groupPaletteIndices: number[][];
  /** Compact group key -> exact nearest-colour index for that group's members. */
  groupTrees: (ColorKdTree | undefined)[];
}

/**
 * Pick the member of a group whose original colour is closest to a pixel.
 *
 * Edge passes must not send every reassigned pixel to the group's *first*
 * member: in tint mode each member has its own target, so using an arbitrary
 * one produces flat, jagged patches along boundaries.
 */
export function nearestPaletteInGroup(
  index: PaletteIndex,
  groupKey: number,
  r: number,
  g: number,
  b: number
): number {
  if (groupKey >= index.groupCount) return groupKey - index.groupCount;
  const candidates = index.groupPaletteIndices[groupKey];
  if (!candidates || candidates.length === 0) return 0;
  if (candidates.length === 1) return candidates[0];

  const tree = index.groupTrees[groupKey];
  if (!tree) return candidates[0];
  const found = tree.nearest(r, g, b);
  return found >= 0 ? found : candidates[0];
}

/**
 * Build the shared palette/group index used by every worker stage.
 *
 * The previous implementation mapped a group id to the *last* palette entry
 * with that id. That made every member of a tinted group resolve to the last
 * member's target color, flattening the texture. This builds a complete map
 * and keeps exact member entries pointing at their own palette index.
 */
export function buildPaletteIndex(
  palette: PaletteColor[],
  colorGroups: ColorGroup[]
): PaletteIndex {
  const paletteSize = palette.length;
  const groupCount = colorGroups.length;
  const groupIndexById = new Map<string, number>();
  colorGroups.forEach((group, index) => groupIndexById.set(group.id, index));

  const paletteToGroup = new Int32Array(paletteSize).fill(-1);
  const paletteToGroupKey = new Int32Array(paletteSize);
  const colorToPaletteIdx = new Map<number, number>();

  for (let i = 0; i < paletteSize; i++) {
    const entry = palette[i];
    const groupIndex = groupIndexById.get(entry.id) ?? -1;
    paletteToGroup[i] = groupIndex;
    paletteToGroupKey[i] = groupIndex >= 0 ? groupIndex : groupCount + i;
    colorToPaletteIdx.set(packRgb(entry.r, entry.g, entry.b), i);
  }

  const compactSize = groupCount + paletteSize;
  const groupKeyToPaletteIdx = new Int32Array(compactSize).fill(-1);
  for (let i = 0; i < paletteSize; i++) {
    const key = paletteToGroupKey[i];
    if (groupKeyToPaletteIdx[key] === -1) groupKeyToPaletteIdx[key] = i;
  }
  // A disabled group has no palette entries. It cannot be reached by a pixel
  // key, but keep the array safe for defensive lookups.
  for (let key = 0; key < compactSize; key++) {
    if (groupKeyToPaletteIdx[key] === -1) groupKeyToPaletteIdx[key] = 0;
  }

  const colorR = new Uint8Array(compactSize);
  const colorG = new Uint8Array(compactSize);
  const colorB = new Uint8Array(compactSize);
  const paletteR = new Uint8Array(paletteSize);
  const paletteG = new Uint8Array(paletteSize);
  const paletteB = new Uint8Array(paletteSize);
  const groupPaletteIndices: number[][] = Array.from({ length: compactSize }, () => []);
  const groupTrees: (ColorKdTree | undefined)[] = new Array(compactSize);

  for (let i = 0; i < paletteSize; i++) {
    const key = groupCount + i;
    colorR[key] = palette[i].r;
    colorG[key] = palette[i].g;
    colorB[key] = palette[i].b;
    paletteR[i] = palette[i].r;
    paletteG[i] = palette[i].g;
    paletteB[i] = palette[i].b;
    groupPaletteIndices[paletteToGroupKey[i]].push(i);
  }

  for (let gi = 0; gi < groupCount; gi++) {
    const group = colorGroups[gi];
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (const member of group.members) {
      const rgb = hexToRgb(member.hex);
      if (!rgb) continue;
      r += rgb.r;
      g += rgb.g;
      b += rgb.b;
      count++;
    }

    if (count > 0) {
      colorR[gi] = Math.round(r / count);
      colorG[gi] = Math.round(g / count);
      colorB[gi] = Math.round(b / count);
    } else {
      // Fall back to the first palette entry belonging to this group.
      let fallback = -1;
      for (let i = 0; i < paletteSize; i++) {
        if (paletteToGroup[i] === gi) {
          fallback = i;
          break;
        }
      }
      if (fallback >= 0) {
        colorR[gi] = palette[fallback].r;
        colorG[gi] = palette[fallback].g;
        colorB[gi] = palette[fallback].b;
      }
    }
  }

  for (let key = 0; key < groupCount; key++) {
    const members = groupPaletteIndices[key];
    if (members.length > 1) {
      // Pass the original palette indices explicitly: the tree returns
      // palette indices, not positions within this group's member subset.
      groupTrees[key] = new ColorKdTree(members.map((i) => palette[i]), members);
    }
  }

  return {
    paletteSize,
    groupCount,
    paletteToGroup,
    paletteToGroupKey,
    groupKeyToPaletteIdx,
    colorToPaletteIdx,
    colorR,
    colorG,
    colorB,
    paletteR,
    paletteG,
    paletteB,
    groupPaletteIndices,
    groupTrees,
  };
}
