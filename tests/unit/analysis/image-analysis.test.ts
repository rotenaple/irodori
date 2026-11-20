import { describe, expect, it } from 'vitest';
import { analyzeImageData } from '../../../utils/imageAnalysis';

function makeImage(width: number, height: number, colors: [number, number, number][], alpha = 255): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const color = colors[p % colors.length];
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = alpha;
  }
  return new ImageData(data, width, height);
}

describe('image analysis', () => {
  it('detects full transparency and returns grouped colors', () => {
    const image = makeImage(8, 8, [[255, 0, 0], [0, 0, 255]]);
    image.data[3] = 0; // one transparent pixel

    const result = analyzeImageData(image, 45);
    expect(result.hasTransparency).toBe(true);
    expect(result.width).toBe(8);
    expect(result.height).toBe(8);
    expect(result.groups.length).toBeGreaterThan(0);
  });

  it('reports opaque images as opaque', () => {
    const image = makeImage(8, 8, [[255, 0, 0], [0, 0, 255]]);
    const result = analyzeImageData(image, 45);
    expect(result.hasTransparency).toBe(false);
  });

  it('keeps large-image analysis bounded and within a regression budget', () => {
    const width = 2048;
    const height = 2048;
    const colors: [number, number, number][] = Array.from({ length: 64 }, (_, index) => [
      (index * 37) % 256,
      (index * 73) % 256,
      (index * 109) % 256,
    ]);
    const image = makeImage(width, height, colors);

    const start = performance.now();
    const result = analyzeImageData(image, 45);
    const elapsed = performance.now() - start;

    expect(result.width).toBe(width);
    expect(result.height).toBe(height);
    expect(result.hasTransparency).toBe(false);
    expect(result.totalSamples).toBeLessThanOrEqual(60_000);
    expect(result.groups.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(5_000);
  });
});
