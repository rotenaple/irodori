import type { CompressionReport } from '../../types';

export const NS_TARGET_BYTES = 150 * 1024;

export interface CompressionResult {
  blob: Blob;
  report: CompressionReport;
}

export interface CompressibleCanvas {
  convertToBlob(options: { type: string; quality?: number }): Promise<Blob>;
}

/**
 * Compress a finished canvas. PNG is always the baseline. JPEG is only tried
 * for opaque output; transparency is never silently discarded. The report
 * tells the caller whether the NationStates target was actually met.
 */
export async function compressCanvas(
  canvas: CompressibleCanvas,
  isAutoMode: boolean,
  preserveAlpha: boolean,
  targetBytes: number = NS_TARGET_BYTES
): Promise<CompressionResult> {
  const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
  if (!isAutoMode) {
    return {
      blob: pngBlob,
      report: { sizeBytes: pngBlob.size, targetMet: true },
    };
  }

  if (pngBlob.size <= targetBytes) {
    return {
      blob: pngBlob,
      report: { targetBytes, sizeBytes: pngBlob.size, targetMet: true },
    };
  }

  if (preserveAlpha) {
    return {
      blob: pngBlob,
      report: { targetBytes, sizeBytes: pngBlob.size, targetMet: false },
    };
  }

  let low = 0.1;
  let high = 1.0;
  let bestBlob = pngBlob;
  for (let i = 0; i < 8; i++) {
    const mid = (low + high) / 2;
    const test = await canvas.convertToBlob({ type: 'image/jpeg', quality: mid });
    if (test.size <= targetBytes) {
      bestBlob = test;
      low = mid;
    } else {
      high = mid;
    }
  }

  return {
    blob: bestBlob,
    report: {
      targetBytes,
      sizeBytes: bestBlob.size,
      targetMet: bestBlob.size <= targetBytes,
    },
  };
}
