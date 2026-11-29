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

const srgbToLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

const linearToSrgb = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

interface Oklab { L: number; a: number; b: number; }

/** RGB (0-255) -> Oklab. Oklab's L is perceptual lightness. */
const rgbToOklab = (r: number, g: number, b: number): Oklab => {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
  return {
    L: 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
  };
};

const oklabToLinearRgb = (lab: Oklab): ColorRGB => {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.2914855480 * lab.b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
};

/** Convert Oklab to RGB, reducing chroma until the colour fits in sRGB. */
const oklabToRgb = (lab: Oklab): ColorRGB => {
  let a = lab.a, b = lab.b;
  let linear = oklabToLinearRgb({ L: lab.L, a, b });
  for (let i = 0; i < 12 && (linear.r < -0.001 || linear.r > 1.001 || linear.g < -0.001 || linear.g > 1.001 || linear.b < -0.001 || linear.b > 1.001); i++) {
    a *= 0.92;
    b *= 0.92;
    linear = oklabToLinearRgb({ L: lab.L, a, b });
  }
  return {
    r: Math.round(Math.max(0, Math.min(1, linearToSrgb(linear.r))) * 255),
    g: Math.round(Math.max(0, Math.min(1, linearToSrgb(linear.g))) * 255),
    b: Math.round(Math.max(0, Math.min(1, linearToSrgb(linear.b))) * 255),
  };
};

/** Perceptual chroma magnitude — unlike HSL saturation, stays small for near-whites. */
export const colorChroma = (r: number, g: number, b: number): number => {
  const lab = rgbToOklab(r, g, b);
  return Math.hypot(lab.a, lab.b);
};

/** Chromatic direction in Oklab for a given HSL hue (cached per 0.1°). */
const directionCache = new Map<number, { a: number; b: number }>();
const oklabHueDirection = (hue: number): { a: number; b: number } => {
  const key = Math.round(hue * 10) / 10;
  const cached = directionCache.get(key);
  if (cached) return cached;
  const saturated = hslToRgb(hue, 100, 50);
  const lab = rgbToOklab(saturated.r, saturated.g, saturated.b);
  const length = Math.hypot(lab.a, lab.b) || 1;
  const direction = { a: lab.a / length, b: lab.b / length };
  // Bounded so a pathological image cannot grow this forever.
  if (directionCache.size > 8192) directionCache.clear();
  directionCache.set(key, direction);
  return direction;
};

const neutralRepresentativeCache = new Map<string, boolean>();
const representativeIsNeutral = (hex: string): boolean => {
  const cached = neutralRepresentativeCache.get(hex);
  if (cached !== undefined) return cached;
  const rep = hexToRgb(hex);
  const lab = rep ? rgbToOklab(rep.r, rep.g, rep.b) : null;
  const neutral = lab ? Math.hypot(lab.a, lab.b) < 0.02 : false;
  if (neutralRepresentativeCache.size > 2048) neutralRepresentativeCache.clear();
  neutralRepresentativeCache.set(hex, neutral);
  return neutral;
};

/** Precomputed source colour, reused for every nearby group's tint. */
export interface TintSource {
  r: number;
  g: number;
  b: number;
  L: number;
  okA: number;
  okB: number;
  chroma: number;
  /** HSL hue, used only to preserve a member's offset from the group hue. */
  hue: number;
}

/** Convert a source pixel once before applying several group tints. */
export const prepareTintSource = (
  r: number,
  g: number,
  b: number,
  out?: TintSource
): TintSource => {
  const lab = rgbToOklab(r, g, b);
  const hsl = rgbToHsl(r, g, b);
  const target = out ?? ({} as TintSource);
  target.r = r;
  target.g = g;
  target.b = b;
  target.L = lab.L;
  target.okA = lab.a;
  target.okB = lab.b;
  target.chroma = Math.hypot(lab.a, lab.b);
  target.hue = hsl.h;
  return target;
};

/**
 * Apply a tint to an already-converted source colour. This is the hot path
 * used by the raster worker: the source Oklab/HSL conversion is shared by
 * every nearby group instead of being repeated per group per pixel.
 */
export const applyTintToPrepared = (
  source: TintSource,
  baseHue: number,
  tint: TintSettings
): ColorRGB => {
  if (tint.isIdentity) return { r: source.r, g: source.g, b: source.b };

  const sourceChroma = source.chroma;
  const neutralThreshold = 0.025;
  const isNeutral = sourceChroma < neutralThreshold;
  let chroma = sourceChroma;
  if (isNeutral && tint.representativeHex && representativeIsNeutral(tint.representativeHex)) {
    // An explicit tint on an achromatic group must produce colour even if the
    // user only moved the hue slider (saturation stays at 0).
    const boost = Math.max(0, Math.min(100, tint.saturation)) / 100;
    chroma = Math.max(chroma, 0.06 + boost * 0.08);
  }

  // Only apply per-member hue offsets for groups with a coherent hue. A
  // mostly-neutral group's "average hue" is noise from tiny colour casts.
  const hueOffset = !isNeutral && tint.groupHasHue !== false
    ? getHueDifference(baseHue, source.hue)
    : 0;
  const direction = oklabHueDirection(shiftHue(tint.hue, hueOffset));
  const saturationScale = 1 + (tint.saturation / 100) * (tint.saturationForce / 100);
  const targetChroma = chroma * Math.max(0, saturationScale);

  const hueForce = tint.hueForce / 100;
  const targetA = direction.a * targetChroma;
  const targetB = direction.b * targetChroma;
  const newA = source.okA + (targetA - source.okA) * hueForce;
  const newB = source.okB + (targetB - source.okB) * hueForce;

  const lightnessOffset = (tint.lightness / 100) * (tint.lightnessForce / 100) * 0.4;
  const newL = Math.max(0, Math.min(1, source.L + lightnessOffset));

  return oklabToRgb({ L: newL, a: newA, b: newB });
};

/**
 * Apply a tint while preserving perceptual lightness.
 *
 * The user only chooses a target hue. The source colour's lightness (Oklab L)
 * is kept, so dark folds and thin outlines stay dark and highlights stay
 * bright. Chroma is carried over from the source, so a muted member stays
 * muted. Advanced sliders remain available as offsets for power users.
 *
 * This is the single tint implementation used by the UI preview, SVG export,
 * and raster worker. Keeping one implementation prevents preview/output drift.
 */
export const applyTintToRgb = (rgb: ColorRGB, baseHue: number, tint: TintSettings): ColorRGB => {
  // An identity tint means "this group was not retinted". It must be an exact
  // no-op: rotating a chromatic pixel to the group's average hue turns, e.g.,
  // a dark blue iris brown when its group's average hue is a meaningless
  // neutral 303 degrees. Returning the source also keeps every antialias step.
  if (tint.isIdentity) return rgb;
  return applyTintToPrepared(prepareTintSource(rgb.r, rgb.g, rgb.b), baseHue, tint);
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
 * A group has a coherent hue when most of its *pixels* (not merely most of its
 * distinct member colours) are chromatic. A huge neutral surface plus a few
 * antialiasing specks must stay classified as neutral.
 */
export const groupHasCoherentHue = (members: ReadonlyArray<ColorInstance>): boolean => {
  let chromatic = 0;
  let total = 0;
  for (const member of members) {
    const hsl = hexToHsl(member.hex);
    if (!hsl) continue;
    const weight = Math.max(1, member.count);
    total += weight;
    if (hsl.s >= 12) chromatic += weight;
  }
  return total > 0 && chromatic / total >= 0.5;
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
export interface HslColor { h: number; s: number; l: number; }

/** HSL-space grouping distance; precompute HSL to avoid repeated conversion. */
export const hslDistance = (a: HslColor, b: HslColor): number => {
  const saturationFactor = Math.min(a.s, b.s) / 100;
  const hueDiff = getHueDistance(a.h, b.h) * saturationFactor * 1.2;
  // Two neutral colours have no hue to distinguish them — they are usually
  // the same surface's highlight and shadow. Use a lighter lightness weight
  // so a white cross and its grey folds stay in one recolourable group.
  const bothNeutral = a.s < 5 && b.s < 5;
  const lightDiff = Math.abs(a.l - b.l) * (bothNeutral ? 0.8 : 1.5);
  const satDiff = Math.abs(a.s - b.s) * 0.7;

  return Math.sqrt(hueDiff * hueDiff + lightDiff * lightDiff + satDiff * satDiff);
};

export const getColorDistance = (c1: ColorRGB, c2: ColorRGB): number =>
  hslDistance(
    rgbToHsl(c1.r, c1.g, c1.b),
    rgbToHsl(c2.r, c2.g, c2.b)
  );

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

const buildFrequencyMap = (imageData: ImageData): { frequencyMap: Record<string, number>; totalSamples: number } => {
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

  return { frequencyMap, totalSamples };
};

export const extractColorGroups = (
  imageData: ImageData,
  distanceThreshold: number = 45
): ExtractionResult => {
  const { frequencyMap, totalSamples } = buildFrequencyMap(imageData);
  return processFrequencyMap(frequencyMap, totalSamples, distanceThreshold);
};

/**
 * Pick a grouping distance that does not let one group swallow the image.
 *
 * Flat images (a few exact colours) tolerate a high threshold. Detailed
 * artwork has thousands of antialiased colours; a high threshold merges
 * unrelated parts into one dominant group. We scan candidate thresholds with
 * a cheap grouping pass (no O(n²) representative scoring) and choose the
 * broadest one that keeps group count and the largest group's share sensible.
 */
const AUTO_THRESHOLDS = [10, 15, 20, 25, 30, 35, 45, 60];

export const chooseDistanceThreshold = (
  frequencyMap: Record<string, number>,
  totalSamples: number
): number => {
  if (totalSamples === 0) return 45;
  const colors: { hex: string; rgb: ColorRGB; count: number; hsl: { h: number; s: number; l: number } }[] =
    Object.entries(frequencyMap).map(([hex, count]) => {
      const rgb = hexToRgb(hex)!;
      return { hex, rgb, count, hsl: rgbToHsl(rgb.r, rgb.g, rgb.b) };
    });
  if (colors.length <= 32) return 45;
  colors.sort((a, b) => b.count - a.count);

  let fallback = AUTO_THRESHOLDS[0];
  let bestScore = -Infinity;
  let bestThreshold = fallback;

  for (const threshold of AUTO_THRESHOLDS) {
    const groups: { count: number; hsl: { h: number; s: number; l: number } }[] = [];
    for (const color of colors) {
      let placed = false;
      for (const group of groups) {
        if (hslDistance(color.hsl, group.hsl) < threshold) {
          group.count += color.count;
          placed = true;
          break;
        }
      }
      if (!placed) groups.push({ count: color.count, hsl: color.hsl });
    }
    const topShare = Math.max(...groups.map((group) => group.count)) / totalSamples;
    // The UI only shows groups above 1% of samples; score that count, not the
    // long tail of antialiasing specks.
    const groupCount = groups.filter((group) => group.count > totalSamples * 0.01).length;

    // Prefer 5-12 groups with no group owning more than ~55% of the image.
    let score = 0;
    if (topShare > 0.55) score -= (topShare - 0.55) * 200;
    if (groupCount < 5) score -= (5 - groupCount) * 4;
    if (groupCount > 12) score -= (groupCount - 12) * 2;
    // Mild preference for broader thresholds when constraints are comparable.
    score += threshold / 100;
    if (score > bestScore) {
      bestScore = score;
      bestThreshold = threshold;
    }
    if (groupCount >= 5 && groupCount <= 12 && topShare <= 0.55) fallback = threshold;
  }

  return bestThreshold || fallback;
};

export const extractColorGroupsAuto = (
  imageData: ImageData
): ExtractionResult & { suggestedThreshold: number } => {
  const { frequencyMap, totalSamples } = buildFrequencyMap(imageData);
  const suggestedThreshold = chooseDistanceThreshold(frequencyMap, totalSamples);
  return {
    ...processFrequencyMap(frequencyMap, totalSamples, suggestedThreshold),
    suggestedThreshold,
  };
};

/**
 * Score = Sum over members j of (count_j / (1 + distance_ij)), which favours
 * dense, frequent colours when picking a group representative.
 *
 * Small groups use the exact sum. Large groups use the most frequent 64
 * colours as density anchors: O(64 x members) instead of O(members²), which
 * matters because a detailed illustration can have tens of thousands of
 * unique colours in a handful of groups.
 */
const DENSITY_ANCHOR_LIMIT = 64;

const scoreMembers = (members: ColorInstance[]): void => {
  if (members.length <= DENSITY_ANCHOR_LIMIT) {
    for (const member of members) {
      let score = 0;
      for (const other of members) {
        score += other.count / (1 + getColorDistance(member.rgb, other.rgb));
      }
      member.score = score;
    }
    return;
  }

  const anchors = members
    .slice()
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex))
    .slice(0, DENSITY_ANCHOR_LIMIT);

  for (const member of members) {
    let score = 0;
    for (const anchor of anchors) {
      if (anchor === member) continue;
      score += anchor.count / (1 + getColorDistance(member.rgb, anchor.rgb));
    }
    member.score = score;
  }
};

const buildGroups = (
  colors: ColorInstance[],
  totalSamples: number,
  distanceThreshold: number
): { groups: ColorGroup[]; allGroups: ColorGroup[]; totalSamples: number } => {
  const sortedColors = [...colors].sort((a, b) => b.count - a.count);
  const groups: ColorGroup[] = [];
  // Reuse HSL conversions across every group comparison; grouping is
  // otherwise O(colours × groups) HSL conversions on a detailed image.
  const hslCache = new Map<ColorInstance, HslColor>();
  const hslOf = (instance: ColorInstance): HslColor => {
    let hsl = hslCache.get(instance);
    if (!hsl) {
      hsl = rgbToHsl(instance.rgb.r, instance.rgb.g, instance.rgb.b);
      hslCache.set(instance, hsl);
    }
    return hsl;
  };

  for (const item of sortedColors) {
    const itemHsl = hslOf(item);
    let placed = false;
    for (const group of groups) {
      if (hslDistance(itemHsl, hslOf(group.members[0])) < distanceThreshold) {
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

    scoreMembers(group.members);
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