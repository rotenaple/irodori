import { extractColorGroups, type ExtractionResult } from './colorUtils';

export interface ImageAnalysisResult extends ExtractionResult {
  width: number;
  height: number;
  hasTransparency: boolean;
}

export function detectTransparency(imageData: ImageData): boolean {
  const data = imageData.data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

/**
 * Analyze a decoded image once: extract/group colors and detect transparency.
 *
 * This function is intentionally pure so it can run in a worker and be
 * benchmarked directly. The transparency scan is a full pass; color sampling
 * is capped by extractColorGroups, so large images do not scale linearly with
 * every pixel for palette grouping.
 */
export function analyzeImageData(
  imageData: ImageData,
  distanceThreshold: number
): ImageAnalysisResult {
  return {
    ...extractColorGroups(imageData, distanceThreshold),
    width: imageData.width,
    height: imageData.height,
    hasTransparency: detectTransparency(imageData),
  };
}
