import { describe, expect, it } from 'vitest';
import { analyzeImageStyle, suggestFeatureTolerance, suggestRecolorMode } from '../../utils/imageStyle';

function imageFrom(pixels: (x: number, y: number) => [number, number, number], w = 32, h = 32): ImageData {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const offset = (y * w + x) * 4;
      const [r, g, b] = pixels(x, y);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  return { data, width: w, height: h } as ImageData;
}

describe('image style / mode suggestion', () => {
  it('chooses palette mode for a flat, few-colour image', () => {
    const image = imageFrom(
      (x, y) => (x < 64 ? (y < 64 ? [255, 0, 0] : [0, 255, 0]) : (y < 64 ? [0, 0, 255] : [255, 255, 255])),
      128,
      128
    );
    const style = analyzeImageStyle(image);
    expect(style.uniqueRatio).toBeLessThan(0.005);
    expect(style.edgeDensity).toBeLessThan(0.02);
    expect(suggestRecolorMode(style)).toBe('palette');
  });

  it('chooses tint mode for a shaded, many-colour image', () => {
    const image = imageFrom((x, y) => [
      Math.round((x / 31) * 255),
      Math.round((y / 31) * 255),
      Math.round(((x + y) / 62) * 255),
    ]);
    const style = analyzeImageStyle(image);
    expect(style.uniqueRatio).toBeGreaterThan(0.5);
    expect(suggestRecolorMode(style)).toBe('tint');
  });

  it('chooses tint mode for hard-edged artwork with many colours', () => {
    // Anime-like: flat fills but many distinct antialiased colours per area.
    const image = imageFrom((x, y) => {
      const band = Math.floor(x / 4);
      const value = (band * 37 + (y % 5) * 11) % 256;
      return [value, (value + 40) % 256, (value + 90) % 256];
    });
    const style = analyzeImageStyle(image);
    expect(style.uniqueRatio).toBeGreaterThan(0.005);
    expect(suggestRecolorMode(style)).toBe('tint');
  });

  it('keeps palette mode for a large flat image', () => {
    // A fixed 50k sample budget is required: stepping both axes by
    // pixelCount/50k sampled only 625 pixels on 4 MP and made a four-colour
    // flag look detailed enough for tint mode.
    const colors: [number, number, number][] = [
      [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255],
    ];
    const image = imageFrom(
      (x, y) => colors[(x < 1000 ? 0 : 1) + (y < 1000 ? 0 : 2)],
      2000,
      2000
    );
    const style = analyzeImageStyle(image);
    expect(style.uniqueRatio).toBeLessThan(0.005);
    expect(style.edgeDensity).toBeLessThan(0.02);
    expect(suggestRecolorMode(style)).toBe('palette');
  });

  it('gives flat art a tight feature tolerance and shaded art a wider one', () => {
    const flat = analyzeImageStyle(imageFrom(
      (x, y) => (x < 16 ? (y < 16 ? [255, 0, 0] : [0, 255, 0]) : (y < 16 ? [0, 0, 255] : [255, 255, 255]))
    ));
    const shaded = analyzeImageStyle(imageFrom((x, y) => {
      const value = Math.round(((x + y) / 62) * 255);
      return [value, (value * 2) % 256, 255 - value];
    }));

    expect(suggestFeatureTolerance(flat)).toBe(16);
    expect(suggestFeatureTolerance(shaded)).toBeGreaterThan(18);
    expect(suggestFeatureTolerance(shaded)).toBeLessThanOrEqual(22);
  });
});
