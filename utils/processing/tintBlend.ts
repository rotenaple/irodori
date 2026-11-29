import type { TintSettings } from '../../types';

export interface TintBlendContext {
  /** Total spatial weight of non-identity (tinted) groups in the window. */
  tintedWeight: number;
  /** Spatial weight of the pixel's own group. */
  coreWeight: number;
  /** A retinted group in the window is achromatic (no meaningful source hue). */
  neutralTinter: boolean;
}

/** sRGB relative luminance (0-1) of a #rrggbb hex colour. */
export function luminanceOfHex(hex?: string): number {
  if (!hex) return 0;
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return 0;
  const n = parseInt(match[1], 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Whether an identity group is a light neutral surface that may yield its
 * boundary pixels to a neighbouring tint. Precompute this per group: doing the
 * regex/pow work per output pixel is a measurable hot-loop cost.
 */
export function isLightNeutralIdentity(
  tint: Pick<TintSettings, 'isIdentity' | 'groupHasHue' | 'representativeHex'>
): boolean {
  return tint.isIdentity === true
    && tint.groupHasHue === false
    && luminanceOfHex(tint.representativeHex) > 0.35;
}

/**
 * Whether an identity (untinted) group's influence may be suppressed at a
 * boundary so a neighbouring tint takes over the antialias fringe.
 *
 * Suppression is only safe around *light* neutral surfaces: white/grey areas
 * collect faint slivers of neighbouring colours, and a retinted achromatic
 * group has no source hue to preserve. A dark neutral-looking group is often
 * a genuine dark chromatic region (an iris, ink, deep shading) whose pixels
 * must keep their own colour — the group's average hue is not meaningful for
 * them, and identity tints are now exact no-ops.
 */
export function identityCanBleed(
  tint: Pick<TintSettings, 'isIdentity' | 'groupHasHue' | 'representativeHex'>,
  { tintedWeight, coreWeight, neutralTinter }: TintBlendContext,
  precomputedLightNeutral?: boolean
): boolean {
  if (!tint.isIdentity) return false;
  const lightNeutral = precomputedLightNeutral ?? isLightNeutralIdentity(tint);
  if (!lightNeutral && !neutralTinter) return false;
  // A tinted group that only grazes the outer window must not flip a pixel
  // deep inside another group.
  return tintedWeight >= coreWeight * 0.1;
}
