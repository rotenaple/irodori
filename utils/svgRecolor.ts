import {
  HTML_COLORS,
  applyTintToHex,
  hexToRgb,
  hslToRgb,
  rgbToHex,
} from './colorUtils';
import type { RecolorPlan } from './recolorPlan';

export interface ParsedColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const PAINT_ATTRIBUTES = [
  'fill',
  'stroke',
  'stop-color',
  'color',
  'flood-color',
  'lighting-color',
  'solid-color',
] as const;

export const PAINT_PROPERTIES = new Set<string>(PAINT_ATTRIBUTES);

const BLOCKED_TAGS = new Set(['script', 'foreignobject']);

const NAMED_COLORS: Record<string, string> = {};
for (const [hex, name] of Object.entries(HTML_COLORS)) {
  NAMED_COLORS[name.toLowerCase()] = hex;
  if (name.toLowerCase().includes('gray')) {
    NAMED_COLORS[name.toLowerCase().replace('gray', 'grey')] = hex;
  }
}
Object.assign(NAMED_COLORS, {
  cyan: '#00ffff',
  fuchsia: '#ff00ff',
  rebeccapurple: '#663399',
});

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

function parseHex(value: string): ParsedColor | null {
  const match = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (!match) return null;
  const hex = match[1];
  if (hex.length !== 3 && hex.length !== 4 && hex.length !== 6 && hex.length !== 8) {
    return null;
  }

  const expanded = hex.length <= 4
    ? hex.split('').map((part) => part + part).join('')
    : hex;
  const rgb = hexToRgb(`#${expanded.slice(0, 6)}`);
  if (!rgb) return null;
  const alpha = expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1;
  return { ...rgb, a: alpha };
}

function parseAlpha(value: string | undefined): number {
  if (value === undefined || value === '') return 1;
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) return clamp(parseFloat(trimmed) / 100, 0, 1);
  return clamp(parseFloat(trimmed), 0, 1);
}

function parseRgbChannel(value: string): number {
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) return clamp((parseFloat(trimmed) / 100) * 255, 0, 255);
  return clamp(parseFloat(trimmed), 0, 255);
}

function parseRgb(value: string): ParsedColor | null {
  const match = /^rgba?\((.*)\)$/i.exec(value);
  if (!match) return null;

  const body = match[1].trim();
  const [channelsPart, slashAlpha] = body.split('/');
  const rawChannels = channelsPart.trim();
  let parts = rawChannels.includes(',')
    ? rawChannels.split(',').map((part) => part.trim())
    : rawChannels.split(/\s+/).filter(Boolean);

  let alphaToken = slashAlpha?.trim();
  if (parts.length >= 4) {
    alphaToken = parts[3];
    parts = parts.slice(0, 3);
  }

  if (parts.length < 3) return null;
  const r = parseRgbChannel(parts[0]);
  const g = parseRgbChannel(parts[1]);
  const b = parseRgbChannel(parts[2]);
  if ([r, g, b].some((channel) => Number.isNaN(channel))) return null;
  return { r, g, b, a: parseAlpha(alphaToken) };
}

function parseHue(value: string): number {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.endsWith('deg')) return parseFloat(trimmed);
  if (trimmed.endsWith('rad')) return (parseFloat(trimmed) * 180) / Math.PI;
  if (trimmed.endsWith('turn')) return parseFloat(trimmed) * 360;
  if (trimmed.endsWith('grad')) return parseFloat(trimmed) * 0.9;
  return parseFloat(trimmed);
}

function parsePercent(value: string): number {
  return clamp(parseFloat(value), 0, 100);
}

function parseHsl(value: string): ParsedColor | null {
  const match = /^hsla?\((.*)\)$/i.exec(value);
  if (!match) return null;

  const body = match[1].trim();
  const [channelsPart, slashAlpha] = body.split('/');
  const rawChannels = channelsPart.trim();
  let parts = rawChannels.includes(',')
    ? rawChannels.split(',').map((part) => part.trim())
    : rawChannels.split(/\s+/).filter(Boolean);

  let alphaToken = slashAlpha?.trim();
  if (parts.length >= 4) {
    alphaToken = parts[3];
    parts = parts.slice(0, 3);
  }
  if (parts.length < 3) return null;

  const h = parseHue(parts[0]);
  const s = parsePercent(parts[1]);
  const l = parsePercent(parts[2]);
  if ([h, s, l].some((channel) => Number.isNaN(channel))) return null;
  const rgb = hslToRgb(((h % 360) + 360) % 360, s, l);
  return { ...rgb, a: parseAlpha(alphaToken) };
}

export function parseCssColor(rawValue: string): ParsedColor | null {
  const value = rawValue.trim().toLowerCase();
  if (!value) return null;
  if (
    value === 'none' ||
    value === 'transparent' ||
    value === 'currentcolor' ||
    value === 'inherit' ||
    value === 'initial' ||
    value === 'unset' ||
    value === 'revert' ||
    value.startsWith('url(')
  ) {
    return null;
  }

  if (value.startsWith('#')) return parseHex(value);
  if (value.startsWith('rgb')) return parseRgb(value);
  if (value.startsWith('hsl')) return parseHsl(value);

  const named = NAMED_COLORS[value];
  return named ? parseHex(named) : null;
}

function formatColor(color: ParsedColor): string {
  const hex = rgbToHex(color.r, color.g, color.b);
  if (color.a >= 0.999) return hex;
  return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${Number(color.a.toFixed(3))})`;
}

function transformPaint(value: string, plan: RecolorPlan): string | null {
  const parsed = parseCssColor(value);
  if (!parsed) return null;

  const sourceHex = rgbToHex(parsed.r, parsed.g, parsed.b);
  const entry = plan.get(sourceHex);
  if (!entry) return null;

  let target: { r: number; g: number; b: number } | null = null;
  if (entry.targetHex) {
    target = hexToRgb(entry.targetHex);
  } else if (entry.tint) {
    target = hexToRgb(applyTintToHex(sourceHex, entry.baseHue, entry.tint));
  }
  if (!target) return null;

  return formatColor({ ...target, a: parsed.a });
}

function transformDeclarations(declarations: string, plan: RecolorPlan): string {
  return declarations
    .split(';')
    .map((declaration) => {
      const colon = declaration.indexOf(':');
      if (colon === -1) return declaration;

      const property = declaration.slice(0, colon).trim().toLowerCase();
      if (!PAINT_PROPERTIES.has(property)) return declaration;

      let value = declaration.slice(colon + 1).trim();
      const important = /!important\s*$/i.test(value);
      if (important) value = value.replace(/!important\s*$/i, '').trim();

      const transformed = transformPaint(value, plan);
      if (!transformed) return declaration;
      return `${declaration.slice(0, colon + 1)} ${transformed}${important ? ' !important' : ''}`;
    })
    .join(';');
}

function transformCss(css: string, plan: RecolorPlan): string {
  // Only transform declaration blocks. Selectors, including #hex-looking IDs,
  // are deliberately left untouched.
  return css.replace(/\{([^{}]*)\}/g, (_match, body: string) => `{${transformDeclarations(body, plan)}}`);
}

function sanitizeDocument(doc: Document): void {
  const elements = Array.from(doc.querySelectorAll('*'));
  for (const element of elements) {
    const tag = element.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) {
      element.remove();
      continue;
    }

    const attributes = Array.from(element.attributes);
    for (const attribute of attributes) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();

      if (name.startsWith('on')) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if ((name === 'href' || name === 'xlink:href') && value && !value.startsWith('#') && !value.startsWith('data:')) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'style' && (value.includes('url(http') || value.includes('@import'))) {
        element.removeAttribute(attribute.name);
      }
    }

    if (tag === 'style' && element.textContent) {
      element.textContent = element.textContent.replace(/@import[^;]+;?/gi, '');
    }
  }
}

export interface SvgRecolorOptions {
  sanitize?: boolean;
}

/**
 * Recolor an SVG using the same source->target/tint plan as raster output.
 *
 * This walks the DOM and only replaces paint values. It never runs a global
 * hex regex over the document, so IDs, `url(#...)` references, CSS selectors,
 * geometry, and text content are preserved.
 */
export function recolorSvg(
  svgContent: string,
  plan: RecolorPlan,
  options: SvgRecolorOptions = {}
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgContent, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid SVG: the file could not be parsed.');
  }

  const root = doc.documentElement;
  if (!root) throw new Error('Invalid SVG: no document element.');

  const elements = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const element of elements) {
    for (const attribute of PAINT_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (value === null) continue;
      const transformed = transformPaint(value, plan);
      if (transformed) element.setAttribute(attribute, transformed);
    }

    const style = element.getAttribute('style');
    if (style) {
      element.setAttribute('style', transformDeclarations(style, plan));
    }

    if (element.tagName.toLowerCase() === 'style' && element.textContent) {
      element.textContent = transformCss(element.textContent, plan);
    }
  }

  if (options.sanitize !== false) {
    sanitizeDocument(doc);
  }

  return new XMLSerializer().serializeToString(doc);
}
