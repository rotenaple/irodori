export const MAX_WORKING_DIMENSION = 4096;

export interface WorkingDimensions {
  width: number;
  height: number;
  scale: number;
}

export interface OutputDimensions {
  width: number;
  height: number;
}

/**
 * Choose the resolution processed by the color/edge pipeline.
 *
 * For downscaled output, process at roughly 2x the final size so edge work
 * still has detail without paying for the full source resolution. Upscaled
 * output processes at source resolution. Very large sources are capped to
 * avoid excessive memory and CPU use.
 */
export function computeWorkingDimensions(
  sourceWidth: number,
  sourceHeight: number,
  targetUpscale: number
): WorkingDimensions {
  const detailScale = targetUpscale < 1 ? Math.min(1, targetUpscale * 2) : 1;
  const capScale = Math.min(
    1,
    MAX_WORKING_DIMENSION / Math.max(1, sourceWidth),
    MAX_WORKING_DIMENSION / Math.max(1, sourceHeight)
  );
  const scale = Math.max(0, Math.min(detailScale, capScale));
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
    scale,
  };
}

export function computeOutputDimensions(
  sourceWidth: number,
  sourceHeight: number,
  targetUpscale: number
): OutputDimensions {
  return {
    width: Math.max(1, Math.round(sourceWidth * targetUpscale)),
    height: Math.max(1, Math.round(sourceHeight * targetUpscale)),
  };
}
