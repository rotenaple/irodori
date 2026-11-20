import { describe, expect, it } from 'vitest';
import {
  applyTintToHex,
  applyTintToRgb,
  calculateGroupBaseHue,
  getHueDifference,
  getHueDistance,
  hexToHsl,
  hexToRgb,
  hslToHex,
  hslToRgb,
  rgbToHex,
  rgbToHsl,
} from '../../../utils/colorUtils';
import type { ColorInstance, TintSettings } from '../../../types';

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
  it('tints greys when achromatic tinting is enabled', () => {
    const settings: TintSettings = {
      ...neutralTint,
      hue: 200,
      saturation: 50,
      includeAchromatic: true,
    };
    const result = applyTintToHex('#808080', 0, settings);
    const hsl = hexToHsl(result)!;

    expect(hsl.s).toBeGreaterThan(30);
    expect(getHueDistance(hsl.h, 200)).toBeLessThanOrEqual(2);
  });

  it('keeps greys neutral when achromatic tinting is disabled', () => {
    const settings: TintSettings = {
      ...neutralTint,
      hue: 200,
      saturation: 50,
      includeAchromatic: false,
    };
    expect(hexToHsl(applyTintToHex('#808080', 0, settings))!.s).toBeLessThan(5);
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
    expect(getHueDistance(hsl.h, 355)).toBeLessThanOrEqual(2);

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
    expect(getHueDistance(hsl.h, 340)).toBeLessThanOrEqual(2);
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
    expect(previousDistance).toBeLessThanOrEqual(1);
  });
});
