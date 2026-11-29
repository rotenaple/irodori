import { perceptualDistSq } from './distance';
import { nearestPaletteInGroup, type PaletteIndex } from './paletteIndex';

export interface BleedGuardInput {
  width: number;
  height: number;
  /** Palette index per pixel. */
  indices: Int32Array;
  /** Original RGBA pixels, used to score candidates. */
  pixels: Uint8ClampedArray;
  paletteIndex: PaletteIndex;
  edgeProtection: number;
  vertexInertia: number;
}

/**
 * Sparse bleed guard: find edge pixels and choose between the two dominant
 * neighboring group colors, with optional inertia toward the current color.
 *
 * The returned array is a new map. Border pixels are copied from the input;
 * they are never treated as "index 0" just because they were not visited by
 * the activity mask.
 */
export function applyBleedGuard(input: BleedGuardInput): Int32Array {
  const {
    width,
    height,
    indices,
    pixels,
    paletteIndex,
    edgeProtection,
    vertexInertia,
  } = input;

  const {
    paletteToGroupKey,
    colorR,
    colorG,
    colorB,
  } = paletteIndex;

  const working = new Int32Array(indices);
  const next = new Int32Array(indices);
  if (edgeProtection <= 0 || width < 3 || height < 3) return working;

  const activeMask = new Uint8Array(indices.length);
  const maxGroups = colorR.length;
  const localCounts = new Uint32Array(maxGroups);
  const foundColors = new Uint32Array(maxGroups);
  const stiffness = 1.0 - (vertexInertia / 100) * 0.8;
  const radius = edgeProtection > 85
    ? 5
    : edgeProtection > 66
      ? 3
      : Math.max(1, Math.round((edgeProtection / 100) * 3));
  const iterations = edgeProtection > 85
    ? 5
    : edgeProtection > 66
      ? 3
      : Math.max(1, Math.round((edgeProtection / 100) * 4));

  for (let iteration = 0; iteration < iterations; iteration++) {
    // Activity pass: only 1px neighbors are needed to find edges.
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const i = row + x;
        const current = working[i];
        const left = working[i - 1];
        const right = working[i + 1];
        const up = working[i - width];
        const down = working[i + width];

        // -1 marks a preserved pixel (disabled group). It must not be edited
        // or used as an edge candidate, otherwise the edge pass would repaint
        // exactly the colors the user asked to keep.
        if (current === -1 || left === -1 || right === -1 || up === -1 || down === -1) {
          activeMask[i] = 0;
          next[i] = current;
        } else if (current !== left || current !== right || current !== up || current !== down) {
          activeMask[i] = 1;
        } else {
          activeMask[i] = 0;
          next[i] = current;
        }
      }
    }

    for (let y = 0; y < height; y++) {
      const row = y * width;
      const yStart = Math.max(0, y - radius);
      const yEnd = Math.min(height - 1, y + radius);
      for (let x = 0; x < width; x++) {
        const index = row + x;
        if (activeMask[index] === 0) continue;

        const xStart = Math.max(0, x - radius);
        const xEnd = Math.min(width - 1, x + radius);
        let foundCount = 0;

        for (let ny = yStart; ny <= yEnd; ny++) {
          const neighborRow = ny * width;
          for (let nx = xStart; nx <= xEnd; nx++) {
            const neighborIndex = working[neighborRow + nx];
            if (neighborIndex < 0) continue;
            const groupKey = paletteToGroupKey[neighborIndex];
            if (localCounts[groupKey] === 0) foundColors[foundCount++] = groupKey;
            localCounts[groupKey]++;
          }
        }

        let m1 = 0;
        let m1c = 0;
        let m2 = 0;
        let m2c = 0;
        let m3 = 0;
        let m3c = 0;

        for (let j = 0; j < foundCount; j++) {
          const groupKey = foundColors[j];
          const count = localCounts[groupKey];
          if (count > m1c) {
            m3 = m2;
            m3c = m2c;
            m2 = m1;
            m2c = m1c;
            m1 = groupKey;
            m1c = count;
          } else if (count > m2c) {
            m3 = m2;
            m3c = m2c;
            m2 = groupKey;
            m2c = count;
          } else if (count > m3c) {
            m3 = groupKey;
            m3c = count;
          }
          localCounts[groupKey] = 0;
        }

        if (m1 !== m2 && m2 !== m3) {
          const d13Sq = perceptualDistSq(colorR[m1], colorG[m1], colorB[m1], colorR[m3], colorG[m3], colorB[m3]);
          const d12Sq = perceptualDistSq(colorR[m1], colorG[m1], colorB[m1], colorR[m2], colorG[m2], colorB[m2]);
          const d23Sq = perceptualDistSq(colorR[m3], colorG[m3], colorB[m3], colorR[m2], colorG[m2], colorB[m2]);
          if (d12Sq + d23Sq + 2 * Math.sqrt(d12Sq * d23Sq) < d13Sq * 1.02) {
            m2 = m3;
            m2c = m3c;
          }
        }
        if (m2c < ((yEnd - yStart + 1) * (xEnd - xStart + 1)) * 0.10) m2 = m1;

        const currentIndex = working[index];
        if (currentIndex < 0) {
          next[index] = currentIndex;
          continue;
        }
        const pixelOffset = index << 2;
        let error1 = perceptualDistSq(
          pixels[pixelOffset], pixels[pixelOffset + 1], pixels[pixelOffset + 2],
          colorR[m1], colorG[m1], colorB[m1]
        );
        let error2 = perceptualDistSq(
          pixels[pixelOffset], pixels[pixelOffset + 1], pixels[pixelOffset + 2],
          colorR[m2], colorG[m2], colorB[m2]
        );
        const currentGroupKey = paletteToGroupKey[currentIndex];
        if (currentGroupKey === m1) error1 *= stiffness;
        else if (currentGroupKey === m2) error2 *= stiffness;

        const targetKey = error1 < error2 ? m1 : m2;
        next[index] = targetKey === currentGroupKey
          ? currentIndex
          : nearestPaletteInGroup(
              paletteIndex,
              targetKey,
              pixels[pixelOffset],
              pixels[pixelOffset + 1],
              pixels[pixelOffset + 2]
            );
      }
    }

    working.set(next);
  }

  return working;
}
