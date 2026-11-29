/**
 * Smooth spatial influence of a low-resolution group on a high-resolution
 * pixel. `dx`/`dy` are distances in *source-pixel* units, so fractional
 * positions are expected.
 *
 * A Gaussian (rather than integer distance tiers such as 1 / 0.5 / 0.2)
 * makes the influence change continuously as the output pixel moves across
 * the source grid. With hard tiers, recoloured boundaries on detailed art
 * showed visible steps and ragged edges.
 */
export function gaussianSpatialWeight(dx: number, dy: number): number {
  return Math.exp(-(dx * dx + dy * dy) * 0.65);
}
