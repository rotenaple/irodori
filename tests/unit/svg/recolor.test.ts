import { describe, expect, it } from 'vitest';
import { buildRecolorPlan, type RecolorPlan } from '../../../utils/recolorPlan';
import { recolorSvg } from '../../../utils/svgRecolor';
import { hexToHsl } from '../../../utils/colorUtils';
import type { ColorGroup, PaletteColor, TintSettings } from '../../../types';

function planFromTargets(targets: Record<string, string>): RecolorPlan {
  const plan: RecolorPlan = new Map();
  for (const [source, target] of Object.entries(targets)) {
    plan.set(source, { targetHex: target, baseHue: 0 });
  }
  return plan;
}

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

function fillOf(svg: string, id: string): string | null {
  const doc = parse(svg);
  return doc.getElementById(id)?.getAttribute('fill') ?? null;
}

describe('SVG recolor', () => {
  it('maps paint values while preserving geometry and attributes', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect id="r" x="1" y="2" width="5" height="6" fill="#ff0000"/></svg>';
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    const doc = parse(output);
    const rect = doc.getElementById('r')!;

    expect(rect.getAttribute('fill')).toBe('#00ff00');
    expect(rect.getAttribute('x')).toBe('1');
    expect(rect.getAttribute('y')).toBe('2');
    expect(rect.getAttribute('width')).toBe('5');
    expect(rect.getAttribute('height')).toBe('6');
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 10 10');
  });

  it('does not corrupt hex-looking IDs, url references, or CSS selectors', () => {
    const input = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="a1b2c3">
            <stop offset="0" stop-color="#ff0000"/>
            <stop offset="1" stop-color="#0000ff"/>
          </linearGradient>
        </defs>
        <style>#a1b2c3 { fill: #ff0000; }</style>
        <rect id="r" fill="url(#a1b2c3)"/>
      </svg>`;
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    const doc = parse(output);

    expect(doc.querySelector('linearGradient')!.getAttribute('id')).toBe('a1b2c3');
    expect(doc.getElementById('r')!.getAttribute('fill')).toBe('url(#a1b2c3)');
    expect(doc.querySelector('style')!.textContent).toContain('#a1b2c3');
    expect(doc.querySelector('style')!.textContent).toContain('fill: #00ff00');
    expect(doc.querySelectorAll('stop')[0].getAttribute('stop-color')).toBe('#00ff00');
  });

  it('supports default group consolidation via buildRecolorPlan', () => {
    const palette: PaletteColor[] = [
      { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'group-1', targetHex: '#ff0000' },
      { r: 250, g: 10, b: 10, hex: '#fa0a0a', id: 'group-1', targetHex: '#ff0000' },
    ];
    const groups: ColorGroup[] = [
      { id: 'group-1', members: [], totalCount: 1, representativeHex: '#ff0000', baseHue: 0 },
    ];
    const plan = buildRecolorPlan(palette, groups);
    const output = recolorSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r" fill="#fa0a0a"/></svg>',
      plan
    );
    expect(fillOf(output, 'r')).toBe('#ff0000');
  });

  it('leaves colors unchanged when their group is not in the plan', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r" fill="#123456"/></svg>';
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    expect(fillOf(output, 'r')).toBe('#123456');
  });

  it('preserves alpha from 8-digit hex values', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r" fill="#ff000080"/></svg>';
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    expect(fillOf(output, 'r')).toBe('rgba(0, 255, 0, 0.502)');
  });

  it('recolors inherited currentColor without replacing the currentColor keyword', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><g id="g" color="#ff0000"><rect id="r" fill="currentColor"/></g></svg>';
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    const doc = parse(output);

    expect(doc.getElementById('g')!.getAttribute('color')).toBe('#00ff00');
    expect(doc.getElementById('r')!.getAttribute('fill')).toBe('currentColor');
  });

  it('handles 4-digit hex with alpha', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r" fill="#f008"/></svg>';
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }));
    expect(fillOf(output, 'r')).toBe('rgba(0, 255, 0, 0.533)');
  });

  it('handles named colors and aliases', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="a" fill="cyan"/><rect id="b" fill="grey"/></svg>';
    const output = recolorSvg(input, planFromTargets({
      '#00ffff': '#ff00ff',
      '#808080': '#ffffff',
    }));
    const doc = parse(output);
    expect(doc.getElementById('a')!.getAttribute('fill')).toBe('#ff00ff');
    expect(doc.getElementById('b')!.getAttribute('fill')).toBe('#ffffff');
  });

  it('handles modern rgb space syntax and inline styles', () => {
    const input = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r" style="fill: rgb(255 0 0 / 50%); stroke: #0000ff"/></svg>';
    const output = recolorSvg(input, planFromTargets({
      '#ff0000': '#00ff00',
      '#0000ff': '#ffff00',
    }));
    const style = parse(output).getElementById('r')!.getAttribute('style')!;
    expect(style).toContain('fill: rgba(0, 255, 0, 0.5)');
    expect(style).toContain('stroke: #ffff00');
  });

  it('applies per-member tint without flattening members', () => {
    const tint: TintSettings = {
      hue: 120,
      saturation: 0,
      lightness: 0,
      hueForce: 100,
      saturationForce: 0,
      lightnessForce: 0,
    };
    const palette: PaletteColor[] = [
      { r: 255, g: 0, b: 0, hex: '#ff0000', id: 'group-1' },
      { r: 0, g: 0, b: 255, hex: '#0000ff', id: 'group-1' },
    ];
    const groups: ColorGroup[] = [
      { id: 'group-1', members: [], totalCount: 1, representativeHex: '#ff0000', baseHue: 0 },
    ];
    const plan = buildRecolorPlan(palette, groups, { 'group-1': tint });
    const output = recolorSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect id="a" fill="#ff0000"/><rect id="b" fill="#0000ff"/></svg>',
      plan
    );
    const doc = parse(output);
    const a = doc.getElementById('a')!.getAttribute('fill')!;
    const b = doc.getElementById('b')!.getAttribute('fill')!;

    expect(a).not.toBe(b);
    // Oklab tinting preserves lightness: pure red becomes a darker green than
    // #00ff00, and blue (offset hue) becomes a red with matching lightness.
    expect(hexToHsl(a)!.h).toBeCloseTo(120, -1);
    expect(hexToHsl(b)!.h).toBeCloseTo(0, -1);
  });

  it('sanitizes scripts, event handlers, and external references', () => {
    const input = `
      <svg xmlns="http://www.w3.org/2000/svg">
        <script>alert(1)</script>
        <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>
        <rect id="r" fill="#ff0000" onload="alert(2)" style="fill:#ff0000"/>
        <a href="https://example.com"><text>link</text></a>
      </svg>`;
    const output = recolorSvg(input, planFromTargets({ '#ff0000': '#00ff00' }), { sanitize: true });
    const doc = parse(output);

    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('foreignObject')).toBeNull();
    expect(doc.querySelector('[onload]')).toBeNull();
    expect(doc.querySelector('a')?.getAttribute('href')).toBeNull();
    expect(doc.getElementById('r')!.getAttribute('fill')).toBe('#00ff00');
  });

  it('rejects malformed SVG', () => {
    expect(() => recolorSvg('<svg><rect></svg>', new Map())).toThrow(/Invalid SVG/);
  });
});
