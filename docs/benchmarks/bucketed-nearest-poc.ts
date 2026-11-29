import { buildNearestColorLut, lookupNearestColor } from '../../utils/processing/nearestColorLut';
import { perceptualDistSq } from '../../utils/processing/distance';
import type { PaletteColor } from '../../types';

/** Proof of concept: bucket palette colours into the same 32^3 grid the LUT uses. */
const BITS = 5;
const SIZE = 1 << BITS;
const CELLS = SIZE * SIZE * SIZE;
const SHIFT = 8 - BITS;

function cell(r: number, g: number, b: number) {
  return ((r >> SHIFT) << (BITS * 2)) | ((g >> SHIFT) << BITS) | (b >> SHIFT);
}

function buildBuckets(palette: PaletteColor[]): number[][] {
  const buckets: number[][] = Array.from({ length: CELLS }, () => []);
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    buckets[cell(p.r, p.g, p.b)].push(i);
  }
  return buckets;
}

function lookupBucket(
  buckets: number[][],
  palette: PaletteColor[],
  r: number,
  g: number,
  b: number,
  maxRadius = 4
): number {
  const cx = r >> SHIFT, cy = g >> SHIFT, cz = b >> SHIFT;
  for (let radius = 0; radius <= maxRadius; radius++) {
    let best = -1;
    let bestDist = Infinity;
    for (let dz = -radius; dz <= radius; dz++) {
      const z = cz + dz;
      if (z < 0 || z >= SIZE) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= SIZE) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const x = cx + dx;
          if (x < 0 || x >= SIZE) continue;
          const bucket = buckets[(x << (BITS * 2)) | (y << BITS) | z];
          for (const i of bucket) {
            const p = palette[i];
            const d = perceptualDistSq(r, g, b, p.r, p.g, p.b);
            if (d < bestDist) { bestDist = d; best = i; }
          }
        }
      }
    }
    if (best >= 0) return best;
  }
  return 0;
}

function bruteExact(palette: PaletteColor[], r: number, g: number, b: number): number {
  let best = 0, bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    const d = perceptualDistSq(r, g, b, p.r, p.g, p.b);
    if (d < bestDist) { bestDist = d; best = i; }
  }
  return best;
}

let seed = 424242;
const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const palette: PaletteColor[] = Array.from({ length: 5000 }, () => {
  const r = Math.floor(next() * 256), g = Math.floor(next() * 256), b = Math.floor(next() * 256);
  return { r, g, b, hex: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, id: 'p' };
});
const queries = Array.from({ length: 20000 }, () => [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)] as const);

const t0 = performance.now();
const lut = buildNearestColorLut(palette);
const lutBuild = performance.now() - t0;

const t1 = performance.now();
const buckets = buildBuckets(palette);
const bucketBuild = performance.now() - t1;

let mismatch1 = 0, mismatch2 = 0, mismatch3 = 0, lutMismatch = 0;
let acc = 0;
const tExact = performance.now();
for (const [r, g, b] of queries) acc += bruteExact(palette, r, g, b);
const exactMs = performance.now() - tExact;

const tLut = performance.now();
for (const [r, g, b] of queries) lookupNearestColor(lut, r, g, b);
const lutMs = performance.now() - tLut;

const tBucket = performance.now();
for (const [r, g, b] of queries) acc += lookupBucket(buckets, palette, r, g, b, 3);
const bucketMs = performance.now() - tBucket;

for (const [r, g, b] of queries) {
  const exact = bruteExact(palette, r, g, b);
  if (lookupNearestColor(lut, r, g, b) !== exact) lutMismatch++;
  if (lookupBucket(buckets, palette, r, g, b, 1) !== exact) mismatch1++;
  if (lookupBucket(buckets, palette, r, g, b, 2) !== exact) mismatch2++;
  if (lookupBucket(buckets, palette, r, g, b, 3) !== exact) mismatch3++;
}

console.log(`P=${palette.length}, ${queries.length} queries; 1 query = 1 exact scan + 1 LUT + 3 bucket scans`);
console.log(`  brute LUT build      : ${lutBuild.toFixed(1)} ms`);
console.log(`  voxel bucket build   : ${bucketBuild.toFixed(1)} ms  (${(lutBuild / bucketBuild).toFixed(0)}x faster)`);
console.log(`  exact scan queries   : ${exactMs.toFixed(1)} ms / ${queries.length}  (${(exactMs / queries.length * 1000).toFixed(1)} us each)`);
console.log(`  quantised LUT queries: ${lutMs.toFixed(1)} ms / ${queries.length}  (${(lutMs / queries.length * 1000).toFixed(1)} us each)`);
console.log(`  bucket r=3 queries   : ${bucketMs.toFixed(1)} ms / ${queries.length}  (${(bucketMs / queries.length * 1000).toFixed(1)} us each)`);
console.log(`  quantised LUT error  : ${(lutMismatch / queries.length * 100).toFixed(2)}% of queries pick a non-exact nearest colour`);
console.log(`  bucket error r=1     : ${(mismatch1 / queries.length * 100).toFixed(2)}%`);
console.log(`  bucket error r=2     : ${(mismatch2 / queries.length * 100).toFixed(2)}%`);
console.log(`  bucket error r=3     : ${(mismatch3 / queries.length * 100).toFixed(2)}%`);
console.log(`  checksum             : ${acc}`);
