import { describe, expect, it } from 'vitest';
import { NS_TARGET_BYTES, compressCanvas } from '../../../utils/processing/compress';

function blobOf(size: number, type: string): Blob {
  return new Blob([new Uint8Array(size)], { type });
}

class FakeCanvas {
  calls: Array<{ type: string; quality?: number }> = [];

  constructor(
    private readonly pngSize: number,
    private readonly jpegSize: (quality: number) => number
  ) {}

  async convertToBlob(options: { type: string; quality?: number }): Promise<Blob> {
    this.calls.push(options);
    if (options.type === 'image/png') return blobOf(this.pngSize, 'image/png');
    return blobOf(this.jpegSize(options.quality ?? 1), 'image/jpeg');
  }
}

describe('compression reporting', () => {
  it('returns PNG unchanged when auto mode is off', async () => {
    const canvas = new FakeCanvas(500, () => 100);
    const result = await compressCanvas(canvas, false, false);
    expect(result.blob.type).toBe('image/png');
    expect(result.report).toEqual({ sizeBytes: 500, targetMet: true });
    expect(canvas.calls).toHaveLength(1);
  });

  it('reports success when PNG already fits the target', async () => {
    const canvas = new FakeCanvas(1000, () => 900);
    const result = await compressCanvas(canvas, true, true);
    expect(result.report.targetBytes).toBe(NS_TARGET_BYTES);
    expect(result.report.targetMet).toBe(true);
    expect(result.blob.type).toBe('image/png');
  });

  it('reports a target miss for transparent output instead of using JPEG', async () => {
    const canvas = new FakeCanvas(NS_TARGET_BYTES + 1, () => 100);
    const result = await compressCanvas(canvas, true, true);
    expect(result.blob.type).toBe('image/png');
    expect(result.report.targetMet).toBe(false);
    expect(result.report.sizeBytes).toBe(NS_TARGET_BYTES + 1);
    expect(canvas.calls.some((call) => call.type === 'image/jpeg')).toBe(false);
  });

  it('uses JPEG for opaque output and reports a met target', async () => {
    const canvas = new FakeCanvas(
      NS_TARGET_BYTES + 1,
      (quality) => (quality < 0.5 ? NS_TARGET_BYTES - 1000 : NS_TARGET_BYTES + 1000)
    );
    const result = await compressCanvas(canvas, true, false);
    expect(result.blob.type).toBe('image/jpeg');
    expect(result.report.targetMet).toBe(true);
    expect(result.report.sizeBytes).toBeLessThanOrEqual(NS_TARGET_BYTES);
  });

  it('reports a target miss when JPEG cannot reach the target', async () => {
    const canvas = new FakeCanvas(NS_TARGET_BYTES + 1, () => NS_TARGET_BYTES + 5000);
    const result = await compressCanvas(canvas, true, false);
    expect(result.blob.type).toBe('image/png');
    expect(result.report.targetMet).toBe(false);
    expect(result.report.targetBytes).toBe(NS_TARGET_BYTES);
  });
});
