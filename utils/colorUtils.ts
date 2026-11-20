import { ColorRGB, ColorGroup, ColorInstance, TintSettings } from '../types';

export const rgbToHex = (r: number, g: number, b: number): string => {
  const componentToHex = (c: number) => {
    const hex = Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
    return hex;
  };
  return `#${componentToHex(r)}${componentToHex(g)}${componentToHex(b)}`.toLowerCase();
};

export const hexToRgb = (hex: string): ColorRGB | null => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
};

export const rgbToHsl = (r: number, g: number, b: number): { h: number; s: number; l: number } => {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
};

export const hslToRgb = (h: number, s: number, l: number): ColorRGB => {
  h /= 360;
  s /= 100;
  l /= 100;
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255)
  };
};

export const hexToHsl = (hex: string): { h: number; s: number; l: number } | null => {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b) : null;
};

export const hslToHex = (h: number, s: number, l: number): string => {
  const rgb = hslToRgb(h, s, l);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
};

// --- Hue Tint Mode Utilities ---

/**
 * Calculate the shortest distance between two hues on the color wheel (0-360).
 * Returns a value between 0 and 180.
 */
export const getHueDistance = (h1: number, h2: number): number => {
  const diff = Math.abs(h1 - h2);
  return Math.min(diff, 360 - diff);
};

/**
 * Calculate the signed hue difference (h2 - h1) taking the shortest path.
 * Returns a value between -180 and 180.
 */
export const getHueDifference = (h1: number, h2: number): number => {
  let diff = h2 - h1;
  // Normalize to shortest path
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
};

/**
 * Shift a hue by a given amount, wrapping around 0-360.
 */
export const shiftHue = (h: number, shift: number): number => {
  let result = h + shift;
  while (result < 0) result += 360;
  while (result >= 360) result -= 360;
  return result;
};

/**
 * Apply full tint settings to an RGB color.
 * Includes hue shift, saturation adjustment, lightness adjustment, and force.
 *
 * This is the single tint implementation used by the UI preview, SVG export,
 * and raster worker. Keeping one implementation prevents preview/output drift.
 */
export const applyTintToRgb = (rgb: ColorRGB, baseHue: number, tint: TintSettings): ColorRGB => {
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

  // Achromatic colours can now be tinted. When opted out, only their
  // lightness changes as before.
  const achromatic = hsl.s < 5;
  if (achromatic && tint.includeAchromatic === false) {
    const lForce = tint.lightnessForce / 100;
    const adjustedL = Math.max(0, Math.min(100, hsl.l + tint.lightness * lForce));
    return hslToRgb(hsl.h, hsl.s, adjustedL);
  }

  // Greys have no hue relationship to the group, so they take the target hue
  // directly. Chromatic members keep their offset from the group's base hue.
  const hueOffset = achromatic ? 0 : getHueDifference(baseHue, hsl.h);
  const targetHue = shiftHue(tint.hue, hueOffset);

  // Apply individual force values for H, S, L.
  const hForce = tint.hueForce / 100;
  const sForce = tint.saturationForce / 100;
  const lForce = tint.lightnessForce / 100;

  // Blend hue based on hueForce using the shortest path around the wheel.
  // A linear blend from 350° to 10° would otherwise travel 340° backwards
  // instead of 20° forwards.
  const newHue = hForce >= 1
    ? targetHue
    : shiftHue(hsl.h, getHueDifference(hsl.h, targetHue) * hForce);

  const saturationShift = tint.saturation * sForce;
  const newS = Math.max(0, Math.min(100, hsl.s + saturationShift));

  const lightnessShift = tint.lightness * lForce;
  const newL = Math.max(0, Math.min(100, hsl.l + lightnessShift));

  return hslToRgb(newHue, newS, newL);
};

/**
 * Apply full tint settings to a hex color. Delegates to applyTintToRgb so the
 * UI, SVG export, and worker cannot drift apart.
 */
export const applyTintToHex = (hex: string, baseHue: number, tint: TintSettings): string => {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const tinted = applyTintToRgb(rgb, baseHue, tint);
  return rgbToHex(tinted.r, tinted.g, tinted.b);
};

/**
 * Calculate the average hue of a color group, weighted by pixel count.
 * Uses circular mean to handle the wrap-around at 0/360.
 */
export const calculateGroupBaseHue = (members: ColorInstance[]): number => {
  let sinSum = 0;
  let cosSum = 0;
  let totalWeight = 0;

  for (const member of members) {
    const hsl = hexToHsl(member.hex);
    if (!hsl || hsl.s < 5) continue; // Skip achromatic colors

    const radians = (hsl.h * Math.PI) / 180;
    const weight = member.count;
    sinSum += Math.sin(radians) * weight;
    cosSum += Math.cos(radians) * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) {
    // All colors are achromatic, return 0 as default
    return 0;
  }

  let avgHue = Math.atan2(sinSum / totalWeight, cosSum / totalWeight) * (180 / Math.PI);
  if (avgHue < 0) avgHue += 360;

  return avgHue;
};

/**
 * Grouping distance in a cylindrical HSL space.
 *
 * The old RGB distance treated dark red and dark blue as neighbours because
 * both are near black in absolute RGB terms. On a wavy flag that merged the
 * folded blue shading into the red group and tore holes in the recolour.
 *
 * Hue now contributes explicitly, scaled by the weaker colour's saturation
 * so greys/whites still group by lightness. Lightness carries the wave folds,
 * so it is weighted enough to keep subtle shading in the same group while
 * hue differences of even ~40° at full saturation push colours apart.
 */
export const getColorDistance = (c1: ColorRGB, c2: ColorRGB): number => {
  const a = rgbToHsl(c1.r, c1.g, c1.b);
  const b = rgbToHsl(c2.r, c2.g, c2.b);

  const saturationFactor = Math.min(a.s, b.s) / 100;
  const hueDiff = getHueDistance(a.h, b.h) * saturationFactor * 1.2;
  const lightDiff = Math.abs(a.l - b.l) * 1.5;
  const satDiff = Math.abs(a.s - b.s) * 0.7;

  return Math.sqrt(hueDiff * hueDiff + lightDiff * lightDiff + satDiff * satDiff);
};

/**
 * Map one member of a group from its source colour to the group's target
 * while keeping that member's offset from the group representative.
 *
 * This is the "preserve shading" transform: if the representative red becomes
 * green, a darker red fold becomes a darker green, and a blue fold that was
 * wrongly absorbed into the group keeps its hue relative to the representative
 * instead of being painted flat red.
 */
export const transferColorOffset = (
  memberHex: string,
  representativeHex: string,
  targetHex: string
): string => {
  const member = hexToRgb(memberHex);
  const representative = hexToRgb(representativeHex);
  const target = hexToRgb(targetHex);
  if (!member || !representative || !target) return targetHex;

  // Transfer the HSL offset from the representative to the target. This
  // keeps a fold's relative saturation and lightness while preserving the
  // target hue, which produced the most natural result on real wavy flags.
  const m = rgbToHsl(member.r, member.g, member.b);
  const r = rgbToHsl(representative.r, representative.g, representative.b);
  const tHsl = rgbToHsl(target.r, target.g, target.b);

  const hue = m.s >= 5 && r.s >= 5
    ? shiftHue(tHsl.h, getHueDifference(r.h, m.h))
    : tHsl.h;
  const saturation = Math.max(0, Math.min(100, tHsl.s + (m.s - r.s)));
  const lightness = Math.max(0, Math.min(100, tHsl.l + (m.l - r.l)));

  const rgb = hexToRgb(hslToHex(hue, saturation, lightness))!;
  return rgbToHex(rgb.r, rgb.g, rgb.b);
};

export const applyMedianFilter = (imageData: ImageData, radius: number = 1): ImageData => {
  const { width, height, data } = imageData;
  const output = new ImageData(new Uint8ClampedArray(data), width, height);
  const outData = output.data;
  const windowSize = (2 * radius + 1) ** 2;

  // Reusable arrays to avoid allocation in loop
  const rs = new Uint8Array(windowSize);
  const gs = new Uint8Array(windowSize);
  const bs = new Uint8Array(windowSize);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let count = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;

        const yOffset = ny * width;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;

          const idx = (yOffset + nx) * 4;
          rs[count] = data[idx];
          gs[count] = data[idx + 1];
          bs[count] = data[idx + 2];
          count++;
        }
      }

      // Fill remaining if window was clipped (edge case), though usually we just sort valid pixels
      // For simplicity/speed on edges, we just use what we gathered.
      // A full quickselect is faster for variable sizes, but for small fixed kernels (3x3, 5x5),
      // a simple sort is often acceptable if we avoid array creation overhead.
      // Since 'count' < windowSize at edges, we sort only the valid portion.

      const validRs = rs.subarray(0, count).sort();
      const validGs = gs.subarray(0, count).sort();
      const validBs = bs.subarray(0, count).sort();
      const midIdx = Math.floor(count / 2);

      const outIdx = (y * width + x) * 4;
      outData[outIdx] = validRs[midIdx];
      outData[outIdx + 1] = validGs[midIdx];
      outData[outIdx + 2] = validBs[midIdx];
      outData[outIdx + 3] = data[outIdx + 3]; // Preserve alpha
    }
  }
  return output;
};

export interface ExtractionResult {
  /** Significant groups, filtered and sorted for the UI. */
  groups: ColorGroup[];
  /** Every grouped color, including groups below the UI threshold. */
  allGroups: ColorGroup[];
  totalSamples: number;
}

export const extractColorGroups = (imageData: ImageData, distanceThreshold: number = 45): ExtractionResult => {
  const data = imageData.data;
  const frequencyMap: Record<string, number> = {};
  let totalSamples = 0;

  // Ignore near-invisible pixels. Transparent PNGs frequently store
  // arbitrary RGB (often 0,0,0) in their alpha=0 pixels; counting those
  // creates a phantom black group that can dominate the palette.
  const ALPHA_THRESHOLD = 8;

  const step = Math.max(1, Math.floor((imageData.width * imageData.height) / 50000)) * 4;
  for (let i = 0; i < data.length; i += step) {
    if (data[i + 3] < ALPHA_THRESHOLD) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const hex = rgbToHex(r, g, b);
    frequencyMap[hex] = (frequencyMap[hex] || 0) + 1;
    totalSamples++;
  }

  return processFrequencyMap(frequencyMap, totalSamples, distanceThreshold);
};

const buildGroups = (
  colors: ColorInstance[],
  totalSamples: number,
  distanceThreshold: number
): { groups: ColorGroup[]; allGroups: ColorGroup[]; totalSamples: number } => {
  const sortedColors = [...colors].sort((a, b) => b.count - a.count);
  const groups: ColorGroup[] = [];

  for (const item of sortedColors) {
    let placed = false;
    for (const group of groups) {
      if (getColorDistance(item.rgb, group.members[0].rgb) < distanceThreshold) {
        group.members.push(item);
        group.totalCount += item.count;
        placed = true;
        break;
      }
    }

    if (!placed) {
      groups.push({
        // Stable id based on the most frequent color in the group. Regrouping
        // with the same input therefore preserves ids and user overrides.
        id: `group-${item.hex.slice(1)}`,
        members: [item],
        totalCount: item.count
      });
    }
  }

  // Post-process groups to calculate percentages and representative scores.
  for (const group of groups) {
    for (const member of group.members) {
      member.percentage = (member.count / group.totalCount) * 100;
    }

    // Score = Sum over all members j of (member[j].count / (1 + distance_ij)).
    // This favors dense areas and high frequency.
    for (let i = 0; i < group.members.length; i++) {
      let score = 0;
      const mI = group.members[i];
      for (let j = 0; j < group.members.length; j++) {
        const mJ = group.members[j];
        const dist = getColorDistance(mI.rgb, mJ.rgb);
        score += mJ.count / (1 + dist);
      }
      mI.score = score;
    }

    group.members.sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  const allGroups = [...groups].sort((a, b) => b.totalCount - a.totalCount);
  const minFrequency = totalSamples * 0.01;
  return {
    groups: allGroups.filter((group) => group.totalCount > minFrequency),
    allGroups,
    totalSamples,
  };
};

const processFrequencyMap = (
  frequencyMap: Record<string, number>,
  totalSamples: number,
  distanceThreshold: number
): ExtractionResult => {
  const colors = Object.entries(frequencyMap).map(([hex, count]) => ({
    hex,
    rgb: hexToRgb(hex)!,
    count,
  }));
  return buildGroups(colors, totalSamples, distanceThreshold);
};

/**
 * Re-group an existing flat color list without re-reading the image. This is
 * used when the grouping slider changes so manual edits and object URLs are
 * not thrown away.
 */
export const groupColorInstances = (
  colors: ColorInstance[],
  totalSamples: number,
  distanceThreshold: number
): ExtractionResult => buildGroups(colors, totalSamples, distanceThreshold);

export const HTML_COLORS: Record<string, string> = {
  "#f0f8ff": "AliceBlue", "#faebd7": "AntiqueWhite", "#00ffff": "Aqua", "#7fffd4": "Aquamarine", "#f0ffff": "Azure",
  "#f5f5dc": "Beige", "#ffe4c4": "Bisque", "#000000": "Black", "#ffebcd": "BlanchedAlmond", "#0000ff": "Blue",
  "#8a2be2": "BlueViolet", "#a52a2a": "Brown", "#deb887": "BurlyWood", "#5f9ea0": "CadetBlue", "#7fff00": "Chartreuse",
  "#d2691e": "Chocolate", "#ff7f50": "Coral", "#6495ed": "CornflowerBlue", "#fff8dc": "Cornsilk", "#dc143c": "Crimson",
  "#00008b": "DarkBlue", "#008b8b": "DarkCyan", "#b8860b": "DarkGoldenRod", "#a9a9a9": "DarkGray", "#006400": "DarkGreen",
  "#bdb76b": "DarkKhaki", "#8b008b": "DarkMagenta", "#556b2f": "DarkOliveGreen", "#ff8c00": "DarkOrange", "#9932cc": "DarkOrchid",
  "#8b0000": "DarkRed", "#e9967a": "DarkSalmon", "#8fbc8f": "DarkSeaGreen", "#483d8b": "DarkSlateBlue", "#2f4f4f": "DarkSlateGray",
  "#00ced1": "DarkTurquoise", "#9400d3": "DarkViolet", "#ff1493": "DeepPink", "#00bfff": "DeepSkyBlue", "#696969": "DimGray",
  "#1e90ff": "DodgerBlue", "#b22222": "FireBrick", "#fffaf0": "FloralWhite", "#228b22": "ForestGreen", "#ff00ff": "Fuchsia",
  "#dcdcdc": "Gainsboro", "#f8f8ff": "GhostWhite", "#ffd700": "Gold", "#daa520": "GoldenRod", "#808080": "Gray",
  "#008000": "Green", "#adff2f": "GreenYellow", "#f0fff0": "HoneyDew", "#ff69b4": "HotPink", "#cd5c5c": "IndianRed",
  "#4b0082": "Indigo", "#fffff0": "Ivory", "#f0e68c": "Khaki", "#e6e6fa": "Lavender", "#fff0f5": "LavenderBlush",
  "#7cfc00": "LawnGreen", "#fffacd": "LemonChiffon", "#add8e6": "LightBlue", "#f08080": "LightCoral", "#e0ffff": "LightCyan",
  "#fafad2": "LightGoldenRodYellow", "#d3d3d3": "LightGray", "#90ee90": "LightGreen", "#ffb6c1": "LightPink", "#ffa07a": "LightSalmon",
  "#20b2aa": "LightSeaGreen", "#87cefa": "LightSkyBlue", "#778899": "LightSlateGray", "#b0c4de": "LightSteelBlue", "#ffffe0": "LightYellow",
  "#00ff00": "Lime", "#32cd32": "LimeGreen", "#faf0e6": "Linen", "#800000": "Maroon",
  "#66cdaa": "MediumAquaMarine", "#0000cd": "MediumBlue", "#ba55d3": "MediumOrchid", "#9370db": "MediumPurple", "#3cb371": "MediumSeaGreen",
  "#7b68ee": "MediumSlateBlue", "#00fa9a": "MediumSpringGreen", "#48d1cc": "MediumTurquoise", "#c71585": "MediumVioletRed", "#191970": "MidnightBlue",
  "#f5fffa": "MintCream", "#ffe4e1": "MistyRose", "#ffe4b5": "Moccasin", "#ffdead": "NavajoWhite", "#000080": "Navy",
  "#fdf5e6": "OldLace", "#808000": "Olive", "#6b8e23": "OliveDrab", "#ffa500": "Orange", "#ff4500": "OrangeRed",
  "#da70d6": "Orchid", "#eee8aa": "PaleGoldenRod", "#98fb98": "PaleGreen", "#afeeee": "PaleTurquoise", "#db7093": "PaleVioletRed",
  "#ffefd5": "PapayaWhip", "#ffdab9": "PeachPuff", "#cd853f": "Peru", "#ffc0cb": "Pink", "#dda0dd": "Plum",
  "#b0e0e6": "PowderBlue", "#800080": "Purple", "#ff0000": "Red", "#bc8f8f": "RosyBrown", "#4169e1": "RoyalBlue",
  "#8b4513": "SaddleBrown", "#fa8072": "Salmon", "#f4a460": "SandyBrown", "#2e8b57": "SeaGreen", "#fff5ee": "SeaShell",
  "#a0522d": "Sienna", "#c0c0c0": "Silver", "#87ceeb": "SkyBlue", "#6a5acd": "SlateBlue", "#708090": "SlateGray",
  "#fffafa": "Snow", "#00ff7f": "SpringGreen", "#4682b4": "SteelBlue", "#d2b48c": "Tan", "#008080": "Teal",
  "#d8bfd8": "Thistle", "#ff6347": "Tomato", "#40e0d0": "Turquoise", "#ee82ee": "Violet", "#f5deb3": "Wheat",
  "#ffffff": "White", "#f5f5f5": "WhiteSmoke", "#ffff00": "Yellow", "#9acd32": "YellowGreen"
};