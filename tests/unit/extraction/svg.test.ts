import { describe, expect, it } from 'vitest';
import { extractSvgColors } from '../../../utils/svgColorExtraction';

function flatColors(svg: string) {
  const result = extractSvgColors(svg, 1);
  return result.allGroups.flatMap((group) => group.members);
}

describe('SVG color extraction', () => {
  it('counts paint values without counting IDs, selectors, or url references', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="a1b2c3">
            <stop stop-color="#ff0000"/>
            <stop stop-color="#0000ff"/>
          </linearGradient>
        </defs>
        <style>
          #a1b2c3 { fill: #00ff00; }
          .x { stroke: cyan; }
        </style>
        <rect fill="url(#a1b2c3)"/>
        <rect fill="#ff0000"/>
        <rect fill="rgb(0 0 255 / 50%)"/>
        <rect style="fill:#ffff00;stroke:#123456"/>
        <rect fill="#ff000080"/>
        <rect fill="transparent"/>
      </svg>`;

    const colors = flatColors(svg);
    const byHex = new Map(colors.map((color) => [color.hex, color.count]));

    expect(byHex.get('#ff0000')).toBe(3); // stop + fill + alpha hex
    expect(byHex.get('#0000ff')).toBe(2); // stop + space-syntax rgb
    expect(byHex.get('#00ff00')).toBe(1); // <style> declaration
    expect(byHex.get('#00ffff')).toBe(1); // cyan alias
    expect(byHex.get('#ffff00')).toBe(1); // inline style
    expect(byHex.get('#123456')).toBe(1); // inline style
    expect(byHex.has('#a1b2c3')).toBe(false);
    expect(byHex.has('#000000')).toBe(false);
  });

  it('handles currentColor, none, hsl(), 4-digit hex, and grey aliases', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <rect fill="currentColor"/>
        <rect fill="none"/>
        <rect fill="hsl(0 100% 50%)"/>
        <rect fill="#f00f"/>
        <rect fill="grey"/>
      </svg>`;

    const colors = flatColors(svg);
    const byHex = new Map(colors.map((color) => [color.hex, color.count]));

    expect(byHex.get('#ff0000')).toBe(2); // hsl + #f00f
    expect(byHex.get('#808080')).toBe(1);
    expect(byHex.has('#000000')).toBe(false);
  });

  it('resolves inherited color for currentColor and handles 4-digit alpha', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <g color="#ff0000"><rect fill="currentColor"/></g>
        <rect fill="#f008"/>
        <rect fill="#f000"/>
      </svg>`;

    const colors = flatColors(svg);
    const byHex = new Map(colors.map((color) => [color.hex, color.count]));

    expect(byHex.get('#ff0000')).toBe(2); // group color + visible 4-digit hex
    expect(byHex.has('#00ff00')).toBe(false);
  });

  it('does not count a gradient id that looks like a hex color', () => {
    const colors = flatColors(`
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="abcdef"/></defs>
        <rect fill="url(#abcdef)"/>
      </svg>`);
    expect(colors).toHaveLength(0);
  });

  it('returns an empty result for malformed SVG instead of throwing', () => {
    const result = extractSvgColors('<svg><rect></svg>', 15);
    expect(result.groups).toEqual([]);
    expect(result.totalSamples).toBe(0);
  });
});
