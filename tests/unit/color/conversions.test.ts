import { describe, expect, it } from 'vitest';
import {
  applyTintToHex,
  applyTintToPrepared,
  applyTintToRgb,
  calculateGroupBaseHue,
  getHueDifference,
  getHueDistance,
  groupHasCoherentHue,
  hexToHsl,
  hexToRgb,
  hslToHex,
  hslToRgb,
  prepareTintSource,
  rgbToHex,
  rgbToHsl,
} from '../../../utils/colorUtils';
import type { ColorInstance, ColorRGB, TintSettings } from '../../../types';

const srgbChannelLuminance = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

const neutralTint: TintSettings = {
  hue: 0,
  saturation: 0,
  lightness: 0,
  hueForce: 100,
  saturationForce: 100,
  lightnessForce: 100,
};

describe('hex/rgb conversion', () => {
  it('round-trips representative colors', () => {
    const colors = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#33569a', '#7f3fbf', '#abcdef'];
    for (const hex of colors) {
      const rgb = hexToRgb(hex);
      expect(rgb).not.toBeNull();
      expect(rgbToHex(rgb!.r, rgb!.g, rgb!.b)).toBe(hex);
    }
  });

  it('rejects malformed hex values', () => {
    expect(hexToRgb('nope')).toBeNull();
    expect(hexToRgb('#fff')).toBeNull();
    expect(hexToRgb('#gggggg')).toBeNull();
  });

  it('clamps rgb components when formatting', () => {
    expect(rgbToHex(-10, 300, 128.4)).toBe('#00ff80');
  });
});

describe('HSL conversion', () => {
  it('round-trips saturated colors within one channel step', () => {
    const colors = [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 128, b: 255 },
      { r: 51, g: 86, b: 154 },
      { r: 120, g: 200, b: 90 },
      { r: 10, g: 10, b: 10 },
      { r: 250, g: 250, b: 250 },
    ];

    for (const color of colors) {
      const hsl = rgbToHsl(color.r, color.g, color.b);
      const roundTrip = hslToRgb(hsl.h, hsl.s, hsl.l);
      expect(Math.abs(roundTrip.r - color.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(roundTrip.g - color.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(roundTrip.b - color.b)).toBeLessThanOrEqual(1);
    }
  });

  it('converts known HSL values', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(120, 100, 50)).toBe('#00ff00');
    expect(hslToHex(240, 100, 50)).toBe('#0000ff');
  });
});

describe('hue math', () => {
  it('measures the shortest distance across the 0/360 boundary', () => {
    expect(getHueDistance(350, 10)).toBe(20);
    expect(getHueDistance(10, 350)).toBe(20);
    expect(getHueDistance(0, 180)).toBe(180);
  });

  it('returns a signed shortest difference', () => {
    expect(getHueDifference(350, 10)).toBe(20);
    expect(getHueDifference(10, 350)).toBe(-20);
    expect(getHueDifference(0, 90)).toBe(90);
  });

  it('computes a count-weighted circular mean', () => {
    const members: ColorInstance[] = [
      { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 1 }, // 0°
      { hex: '#ffff00', rgb: { r: 255, g: 255, b: 0 }, count: 1 }, // 60°
    ];
    const hue = calculateGroupBaseHue(members);
    expect(getHueDistance(hue, 30)).toBeLessThan(0.001);
  });
});

describe('tint application', () => {
  it('preserves perceptual lightness while changing hue', () => {
    // A dark edge must stay dark and a bright highlight must stay bright, even
    // when the hue moves a long way (red -> blue is very different in HSL L).
    const settings: TintSettings = { ...neutralTint, hue: 220 };
    for (const hex of ['#2b0000', '#800000', '#ff5555', '#ffcccc']) {
      const before = hexToRgb(hex)!;
      const after = applyTintToRgb(before, 0, settings);
      const luminance = (c: ColorRGB) =>
        0.2126 * srgbChannelLuminance(c.r) + 0.7152 * srgbChannelLuminance(c.g) + 0.0722 * srgbChannelLuminance(c.b);
      const beforeL = luminance(before);
      const afterL = luminance(after);
      // Within a perceptual step and, crucially, same ordering.
      expect(Math.abs(beforeL - afterL)).toBeLessThan(0.035);
    }
    const shades = ['#2b0000', '#800000', '#ff5555', '#ffcccc']
      .map((hex) => applyTintToHex(hex, 0, settings));
    const lightness = (hex: string) => {
      const c = hexToRgb(hex)!;
      return 0.2126 * srgbChannelLuminance(c.r) + 0.7152 * srgbChannelLuminance(c.g) + 0.0722 * srgbChannelLuminance(c.b);
    };
    for (let i = 1; i < shades.length; i++) {
      expect(lightness(shades[i])).toBeGreaterThan(lightness(shades[i - 1]));
    }
  });

  it('keeps greys neutral when no tint is applied', () => {
    const identity: TintSettings = { ...neutralTint, hue: 0, representativeHex: '#808080', isIdentity: true };
    expect(applyTintToHex('#808080', 0, identity)).toBe('#808080');
  });

  it('is an exact no-op for chromatic pixels even with a meaningless base hue', () => {
    // A dark blue iris can be grouped with mostly-neutral dark pixels whose
    // average hue is 303 degrees. An identity tint must never rotate it to
    // that hue (which made the iris brown).
    const identity: TintSettings = { ...neutralTint, hue: 303, representativeHex: '#4e4948', isIdentity: true };
    expect(applyTintToRgb({ r: 15, g: 58, b: 78 }, 303, identity)).toEqual({ r: 15, g: 58, b: 78 });
  });

  it('tints an achromatic group automatically from its representative', () => {
    const settings: TintSettings = {
      ...neutralTint,
      hue: 200,
      saturation: 60,
      representativeHex: '#808080',
    };
    const result = applyTintToHex('#808080', 0, settings);
    expect(hexToHsl(result)!.s).toBeGreaterThan(15);
    expect(getHueDistance(hexToHsl(result)!.h, 200)).toBeLessThanOrEqual(10);
  });

  it('does not tint a neutral pixel inside a chromatic group', () => {
    // A white fold in a red group has no chroma to rotate; it must stay white
    // when the red group is tinted green.
    const settings: TintSettings = {
      ...neutralTint,
      hue: 120,
      saturation: 60,
      representativeHex: '#d81425',
    };
    expect(applyTintToHex('#f7f7f7', 0, settings)).toBe('#f7f7f7');
  });

  it('is an identity transform at zero force', () => {
    const settings: TintSettings = {
      ...neutralTint,
      hue: 200,
      saturation: 40,
      lightness: -20,
      hueForce: 0,
      saturationForce: 0,
      lightnessForce: 0,
    };
    expect(applyTintToHex('#33569a', 220, settings)).toBe('#33569a');
  });

  it('takes the shortest path around the hue wheel at partial force', () => {
    // Source hue is 0°. Target 350° is only -10° away. At 50% force the
    // result should be ~355°, not 175° (the long way around).
    const settings: TintSettings = {
      ...neutralTint,
      hue: 350,
      hueForce: 50,
    };
    const result = applyTintToHex('#ff0000', 0, settings);
    const hsl = hexToHsl(result)!;
    expect(getHueDistance(hsl.h, 355)).toBeLessThanOrEqual(10);

    const rgbResult = applyTintToRgb({ r: 255, g: 0, b: 0 }, 0, settings);
    expect(rgbToHex(rgbResult.r, rgbResult.g, rgbResult.b)).toBe(result);
  });

  it('takes the shortest path in the other direction', () => {
    // Source hue 300°, target 20° is +80° away. At 50% force => 340°.
    const settings: TintSettings = {
      ...neutralTint,
      hue: 20,
      hueForce: 50,
    };
    const result = applyTintToHex('#ff00ff', 300, settings);
    const hsl = hexToHsl(result)!;
    expect(getHueDistance(hsl.h, 340)).toBeLessThanOrEqual(10);
  });

  it('moves monotonically toward the target hue as force increases', () => {
    const targetHue = 120;
    let previousDistance = getHueDistance(0, targetHue);
    for (const force of [25, 50, 75, 100]) {
      const result = applyTintToHex('#ff0000', 0, { ...neutralTint, hue: targetHue, hueForce: force });
      const distance = getHueDistance(hexToHsl(result)!.h, targetHue);
      expect(distance).toBeLessThanOrEqual(previousDistance + 0.5);
      previousDistance = distance;
    }
    expect(previousDistance).toBeLessThanOrEqual(8);
  });

  it('prepared and direct tint paths are identical', () => {
    const tints: TintSettings[] = [
      { ...neutralTint, hue: 120, saturation: 40 },
      { ...neutralTint, hue: 300, saturation: 0, representativeHex: '#808080', groupHasHue: false },
      { ...neutralTint, hue: 40, lightness: 25, hueForce: 60 },
    ];
    for (const tint of tints) {
      for (const hex of ['#0f3a4e', '#f7f7f7', '#ff0000', '#123456']) {
        const rgb = hexToRgb(hex)!;
        const direct = applyTintToRgb(rgb, 206.5, tint);
        const prepared = applyTintToPrepared(prepareTintSource(rgb.r, rgb.g, rgb.b), 206.5, tint);
        expect(prepared).toEqual(direct);
      }
    }
  });
});

describe('group hue coherence', () => {
  it('weights neutral pixels rather than distinct member colours', () => {
    const members: ColorInstance[] = [
      { hex: '#808080', rgb: { r: 128, g: 128, b: 128 }, count: 1_000_000 },
      { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 1 },
      { hex: '#00ff00', rgb: { r: 0, g: 255, b: 0 }, count: 1 },
    ];
    expect(groupHasCoherentHue(members)).toBe(false);
    expect(groupHasCoherentHue([
      { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 900 },
      { hex: '#808080', rgb: { r: 128, g: 128, b: 128 }, count: 100 },
    ])).toBe(true);
  });
});
