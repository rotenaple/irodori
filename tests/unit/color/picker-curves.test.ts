import { describe, expect, it } from 'vitest';
import {
  hueToPerceptual,
  lightnessToY,
  perceptualToHue,
  yToLightness,
} from '../../../utils/colorPickerCurves';

describe('color picker curves', () => {
  it('round-trips hue positions through the perceptual mapping', () => {
    for (const position of [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.9, 1]) {
      const roundTrip = hueToPerceptual(perceptualToHue(position));
      expect(roundTrip).toBeCloseTo(position, 5);
    }
  });

  it('round-trips lightness positions through the asymmetric curve', () => {
    for (const y of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const roundTrip = lightnessToY(yToLightness(y)) / 100;
      expect(roundTrip).toBeCloseTo(y, 5);
    }
  });

  it('keeps white at the top and black at the bottom', () => {
    expect(yToLightness(0)).toBe(100);
    expect(yToLightness(1)).toBe(0);
  });
});
