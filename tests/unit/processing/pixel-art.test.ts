import { describe, expect, it } from 'vitest';
import { majorityDownsample } from '../../../utils/processing/pixelArt';

function image(width: number, height: number, pixels: number[][]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  pixels.forEach((pixel, index) => {
    data.set(pixel, index * 4);
  });
  return new ImageData(data, width, height);
}

describe('pixel-art majority downsample', () => {
  it('chooses the majority color in each block', () => {
    // 3x2 source -> 1x1 block (3x2): 4 red pixels beat 2 blue pixels.
    const source = image(3, 2, [
      [255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255],
      [0, 0, 255, 255], [255, 0, 0, 255], [0, 0, 255, 255],
    ]);
    const output = majorityDownsample(source, 3, 2);
    expect(output.width).toBe(1);
    expect(output.height).toBe(1);
    expect(Array.from(output.data)).toEqual([255, 0, 0, 255]);
  });

  it('produces one output pixel per block', () => {
    const source = image(4, 4, Array.from({ length: 16 }, (_, i) =>
      i % 2 === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]
    ));
    const output = majorityDownsample(source, 2, 2);
    expect(output.width).toBe(2);
    expect(output.height).toBe(2);
    // Each 2x2 block has two red and two blue; first-seen wins deterministically.
    expect(Array.from(output.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
  });

  it('preserves fully transparent blocks', () => {
    const source = image(2, 2, [
      [0, 0, 0, 0], [0, 0, 0, 0],
      [0, 0, 0, 0], [0, 0, 0, 0],
    ]);
    const output = majorityDownsample(source, 2, 2);
    expect(Array.from(output.data)).toEqual([0, 0, 0, 0]);
  });

  it('rejects blocks larger than the source', () => {
    const source = image(1, 1, [[255, 0, 0, 255]]);
    expect(() => majorityDownsample(source, 2, 2)).toThrow(/larger than the source/);
  });
});
