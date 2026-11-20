/**
 * Fast perceptual squared distance using integer weights (306, 601, 117 sum
 * to 1024). This is the single distance implementation used by extraction,
 * grouping, palette matching, and edge processing.
 */
export const perceptualDistSq = (
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number => {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (dr * dr * 306 + dg * dg * 601 + db * db * 117) >> 10;
};

export const perceptualDistance = (
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number => Math.sqrt(perceptualDistSq(r1, g1, b1, r2, g2, b2));
