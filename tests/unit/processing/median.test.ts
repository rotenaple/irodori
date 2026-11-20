import { describe, expect, it } from 'vitest';
import { applyMedianFilter } from '../../../utils/colorUtils';

function imageFromRows(rows: number[][]): ImageData {
  const height = rows.length;
  const width = rows[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const value = rows[y][x];
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  return new ImageData(data, width, height);
}

describe('median filter', () => {
  it('removes a single-pixel impulse', () => {
    const input = imageFromRows([
      [0, 0, 0],
      [0, 255, 0],
      [0, 0, 0],
    ]);
    const output = applyMedianFilter(input, 1);
    expect(output.data[4 * 4]).toBe(0); // center pixel
    expect(output.data[0]).toBe(0);
  });

  it('keeps a hard edge intact', () => {
    const input = imageFromRows([
      [0, 0, 0, 255, 255, 255],
      [0, 0, 0, 255, 255, 255],
      [0, 0, 0, 255, 255, 255],
      [0, 0, 0, 255, 255, 255],
      [0, 0, 0, 255, 255, 255],
    ]);
    const output = applyMedianFilter(input, 1);
    for (let y = 0; y < 5; y++) {
      expect(output.data[(y * 6 + 2) * 4]).toBe(0);
      expect(output.data[(y * 6 + 3) * 4]).toBe(255);
    }
  });

  it('preserves alpha', () => {
    const input = imageFromRows([[10, 20, 30]]);
    input.data[3] = 77;
    const output = applyMedianFilter(input, 1);
    expect(output.data[3]).toBe(77);
  });
});
