import { buildNearestColorLut } from '../../utils/processing/nearestColorLut';
import { buildPaletteIndex, nearestPaletteInGroup } from '../../utils/processing/paletteIndex';
import { perceptualDistSq } from '../../utils/processing/distance';
import type { PaletteColor } from '../../types';

function makePalette(size: number): PaletteColor[] {
  const out: PaletteColor[] = [];
  let seed = 12345;
  const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < size; i++) {
    const r = Math.floor(next() * 256);
    const g = Math.floor(next() * 256);
    const b = Math.floor(next() * 256);
    out.push({ r, g, b, hex: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, id: `group-${i % 10}` });
  }
  return out;
}

console.log('palette LUT build (real buildNearestColorLut, 32^3 cells):');
for (const size of [50, 200, 1000, 3000, 5000]) {
  const palette = makePalette(size);
  const t = performance.now();
  const lut = buildNearestColorLut(palette);
  console.log(`  P=${String(size).padStart(4)}  ${(performance.now() - t).toFixed(1).padStart(7)} ms  lut=${lut.length}`);
}

console.log('\nnearestPaletteInGroup over a large group (120k edge pixels, real fn):');
for (const members of [10, 100, 500, 1500]) {
  const palette = makePalette(members).map((p) => ({ ...p, id: 'g' }));
  const index = buildPaletteIndex(palette, [{
    id: 'g',
    members: palette.map((p) => ({ hex: p.hex, rgb: { r: p.r, g: p.g, b: p.b }, count: 1 })),
    totalCount: members,
  }]);
  const t = performance.now();
  let acc = 0;
  for (let i = 0; i < 120000; i++) {
    acc += nearestPaletteInGroup(index, 0, i & 255, (i >> 8) & 255, (i >> 16) & 255);
  }
  console.log(`  members=${String(members).padStart(4)}  ${(performance.now() - t).toFixed(1).padStart(7)} ms  (acc=${acc})`);
}

console.log('\nperceptualDistSq throughput baseline:');
let acc = 0;
const t = performance.now();
for (let i = 0; i < 1_000_000; i++) acc += perceptualDistSq(i & 255, (i >> 8) & 255, 0, 128, 128, 128);
console.log(`  1e6 calls ${(performance.now() - t).toFixed(1)} ms (acc=${acc})`);
