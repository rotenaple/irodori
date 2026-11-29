import { groupColorInstances } from '../../utils/colorUtils';
import { buildHighlightMasks } from '../../utils/highlightMasks';
import type { ColorInstance } from '../../types';

function makeColors(n: number): ColorInstance[] {
  let seed = 987654321;
  const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const out: ColorInstance[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(next() * 256);
    const g = Math.floor(next() * 256);
    const b = Math.floor(next() * 256);
    out.push({ hex: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, rgb: { r, g, b }, count: 1 + Math.floor(next() * 20) });
  }
  return out;
}

console.log('groupColorInstances (extraction grouping, real fn):');
for (const n of [2000, 10000, 30000, 50000]) {
  const colors = makeColors(n);
  const t = performance.now();
  const result = groupColorInstances(colors, n, 30);
  console.log(`  uniqueColors=${String(n).padStart(5)} -> groups=${String(result.allGroups.length).padStart(4)}  ${(performance.now() - t).toFixed(1).padStart(8)} ms`);
}

console.log('\nbuildHighlightMasks (main-thread memo on group change, real fn):');
for (const side of [512, 1024, 2048]) {
  const pixels = new Uint32Array(side * side);
  for (let i = 0; i < pixels.length; i++) pixels[i] = 0xff000000 | ((i * 2654435761) >>> 0 & 0xffffff);
  const groups = Array.from({ length: 40 }, (_, gi) => ({
    id: `g${gi}`,
    members: [{ hex: `#${gi.toString(16).padStart(2, '0')}0000`, rgb: { r: gi, g: 0, b: 0 }, count: 1 }],
    totalCount: 1,
  }));
  const t = performance.now();
  const masks = buildHighlightMasks(pixels, groups);
  console.log(`  ${side}x${side}  ${(performance.now() - t).toFixed(1).padStart(8)} ms  (group buckets ${masks.groupIndices.length})`);
}
