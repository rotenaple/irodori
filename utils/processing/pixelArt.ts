/**
 * Reduce an image to pixel-art blocks by choosing the most frequent exact
 * RGBA value in each block. This is the "majority color" behavior described
 * in the UI; a smoothed/nearest drawImage call is not equivalent.
 */
export function majorityDownsample(
  source: ImageData,
  blockWidth: number,
  blockHeight: number
): ImageData {
  const width = Math.max(1, Math.floor(blockWidth));
  const height = Math.max(1, Math.floor(blockHeight));
  const targetWidth = Math.floor(source.width / width);
  const targetHeight = Math.floor(source.height / height);

  if (targetWidth <= 0 || targetHeight <= 0) {
    throw new Error('Pixel-art block size is larger than the source image.');
  }

  const output = new ImageData(targetWidth, targetHeight);
  const src = source.data;
  const dst = output.data;
  const counts = new Map<number, number>();

  for (let by = 0; by < targetHeight; by++) {
    for (let bx = 0; bx < targetWidth; bx++) {
      counts.clear();
      let bestKey = 0;
      let bestCount = 0;

      for (let y = 0; y < height; y++) {
        const sourceY = by * height + y;
        for (let x = 0; x < width; x++) {
          const i = (sourceY * source.width + bx * width + x) * 4;
          const key =
            (src[i + 3] << 24) |
            (src[i + 2] << 16) |
            (src[i + 1] << 8) |
            src[i];
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          if (count > bestCount) {
            bestCount = count;
            bestKey = key;
          }
        }
      }

      const o = (by * targetWidth + bx) * 4;
      dst[o] = bestKey & 0xff;
      dst[o + 1] = (bestKey >>> 8) & 0xff;
      dst[o + 2] = (bestKey >>> 16) & 0xff;
      dst[o + 3] = (bestKey >>> 24) & 0xff;
    }
  }

  return output;
}
