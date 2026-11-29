import { perceptualDistSq } from './distance';

const AXIS_WEIGHTS = [306, 601, 117] as const;

/**
 * Balanced k-d tree over RGB colours with exact nearest-neighbour search.
 *
 * Split planes prune whole subtrees using the same weighted squared distance
 * the rest of the pipeline uses, so results match a full palette scan while
 * typical queries examine only a few dozen colours.
 */
export class ColorKdTree {
  private r: Float64Array;
  private g: Float64Array;
  private b: Float64Array;
  private paletteIndex: Int32Array;
  private positionByPaletteIndex: Int32Array;
  private left: Int32Array;
  private right: Int32Array;
  private axis: Uint8Array;
  private stack: Int32Array;
  private root = -1;

  constructor(
    colors: ReadonlyArray<{ r: number; g: number; b: number }>,
    indices?: ReadonlyArray<number>
  ) {
    const n = colors.length;
    this.r = new Float64Array(n);
    this.g = new Float64Array(n);
    this.b = new Float64Array(n);
    this.paletteIndex = new Int32Array(n);
    let maxIndex = n - 1;
    if (indices) for (const index of indices) if (index > maxIndex) maxIndex = index;
    this.positionByPaletteIndex = new Int32Array(Math.max(0, maxIndex + 1)).fill(-1);
    this.left = new Int32Array(n).fill(-1);
    this.right = new Int32Array(n).fill(-1);
    this.axis = new Uint8Array(n);
    this.stack = new Int32Array(n + 1);

    for (let i = 0; i < n; i++) {
      this.r[i] = colors[i].r;
      this.g[i] = colors[i].g;
      this.b[i] = colors[i].b;
      const paletteIndex = indices ? indices[i] : i;
      this.paletteIndex[i] = paletteIndex;
      this.positionByPaletteIndex[paletteIndex] = i;
    }
    if (n > 0) this.root = this.build(0, n - 1, 0);
  }

  private coord(node: number, axis: number): number {
    return axis === 0 ? this.r[node] : axis === 1 ? this.g[node] : this.b[node];
  }

  private build(start: number, end: number, depth: number): number {
    if (start > end) return -1;

    // Split on the widest-spread axis so the tree stays balanced in colour
    // space regardless of whether the palette is mostly greys or mostly hues.
    let minR = Infinity, maxR = -Infinity;
    let minG = Infinity, maxG = -Infinity;
    let minB = Infinity, maxB = -Infinity;
    for (let i = start; i <= end; i++) {
      const r = this.r[i], g = this.g[i], b = this.b[i];
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (g < minG) minG = g; if (g > maxG) maxG = g;
      if (b < minB) minB = b; if (b > maxB) maxB = b;
    }
    const spreads = [maxR - minR, maxG - minG, maxB - minB];
    const axis = spreads[0] >= spreads[1] && spreads[0] >= spreads[2]
      ? 0
      : spreads[1] >= spreads[2] ? 1 : 2;

    const mid = (start + end) >> 1;
    this.selectByAxis(start, end, mid, axis);
    this.axis[mid] = axis;
    this.left[mid] = this.build(start, mid - 1, depth + 1);
    this.right[mid] = this.build(mid + 1, end, depth + 1);
    return mid;
  }

  /** Partial in-place quickselect: place the k-th smallest coordinate at k. */
  private selectByAxis(start: number, end: number, k: number, axis: number): void {
    let lo = start;
    let hi = end;
    while (lo < hi) {
      const pivot = this.coord((lo + hi) >> 1, axis);
      let i = lo;
      let j = hi;
      while (i <= j) {
        while (this.coord(i, axis) < pivot) i++;
        while (this.coord(j, axis) > pivot) j--;
        if (i <= j) {
          this.swap(i, j);
          i++;
          j--;
        }
      }
      if (k <= j) hi = j;
      else if (k >= i) lo = i;
      else return;
    }
  }

  private swap(a: number, b: number): void {
    if (a === b) return;
    let t = this.r[a]; this.r[a] = this.r[b]; this.r[b] = t;
    t = this.g[a]; this.g[a] = this.g[b]; this.g[b] = t;
    t = this.b[a]; this.b[a] = this.b[b]; this.b[b] = t;
    const ti = this.paletteIndex[a]; this.paletteIndex[a] = this.paletteIndex[b]; this.paletteIndex[b] = ti;
    this.positionByPaletteIndex[this.paletteIndex[a]] = a;
    this.positionByPaletteIndex[this.paletteIndex[b]] = b;
  }

  /**
   * Return the palette index of the closest colour, with first-index tie
   * breaking. A hint (previously found index) tightens the search bound,
   * which is valuable when building a LUT over a grid of nearby queries.
   */
  nearest(r: number, g: number, b: number, hintIndex = -1): number {
    if (this.root < 0) return -1;

    let bestIndex = -1;
    let bestDistance = Infinity;
    if (hintIndex >= 0 && hintIndex < this.positionByPaletteIndex.length) {
      const hintPosition = this.positionByPaletteIndex[hintIndex];
      if (hintPosition >= 0) {
        bestIndex = hintIndex;
        bestDistance = perceptualDistSq(r, g, b, this.r[hintPosition], this.g[hintPosition], this.b[hintPosition]);
      }
    }

    const stack = this.stack;
    let stackSize = 0;
    stack[stackSize++] = this.root;

    while (stackSize > 0) {
      const node = stack[--stackSize];
      const nr = this.r[node], ng = this.g[node], nb = this.b[node];
      const distance = perceptualDistSq(r, g, b, nr, ng, nb);
      if (distance < bestDistance || (distance === bestDistance && this.paletteIndex[node] < bestIndex)) {
        bestDistance = distance;
        bestIndex = this.paletteIndex[node];
      }

      const axis = this.axis[node];
      const delta = axis === 0 ? r - nr : axis === 1 ? g - ng : b - nb;
      const bound = (delta * delta * AXIS_WEIGHTS[axis]) >> 10;

      const near = delta < 0 ? this.left[node] : this.right[node];
      const far = delta < 0 ? this.right[node] : this.left[node];
      if (near >= 0) stack[stackSize++] = near;
      if (far >= 0 && bound <= bestDistance) stack[stackSize++] = far;
    }

    return bestIndex;
  }
}
