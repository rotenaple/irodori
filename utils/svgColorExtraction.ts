import { groupColorInstances, hexToRgb, rgbToHex, type ExtractionResult } from './colorUtils';
import {
  PAINT_ATTRIBUTES,
  PAINT_PROPERTIES,
  parseCssColor,
} from './svgRecolor';

function countPaint(
  counts: Map<string, number>,
  rawValue: string
): boolean {
  const parsed = parseCssColor(rawValue);
  if (!parsed || parsed.a <= 0) return false;
  const hex = rgbToHex(parsed.r, parsed.g, parsed.b);
  counts.set(hex, (counts.get(hex) ?? 0) + 1);
  return true;
}

/**
 * Extract paint colors from an SVG by walking the DOM. Unlike a global regex,
 * this does not count hex-looking ids, `url(#...)` references, or CSS
 * selectors as colors, and it understands inline style, `<style>` blocks,
 * gradients, alpha hex, modern rgb()/hsl() syntax, and named-color aliases.
 */
export const extractSvgColors = (
  svgContent: string,
  distanceThreshold: number = 15
): ExtractionResult => {
  const empty: ExtractionResult = { groups: [], allGroups: [], totalSamples: 0 };
  if (typeof DOMParser === 'undefined') return empty;

  const doc = new DOMParser().parseFromString(svgContent, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return empty;

  const root = doc.documentElement;
  if (!root) return empty;

  const counts = new Map<string, number>();
  let totalSamples = 0;
  const count = (value: string) => {
    if (countPaint(counts, value)) totalSamples++;
  };

  const elements = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const element of elements) {
    // Inline style overrides presentation attributes for the same property.
    const styledProperties = new Set<string>();
    const style = element.getAttribute('style');
    if (style) {
      for (const declaration of style.split(';')) {
        const colon = declaration.indexOf(':');
        if (colon === -1) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        if (!PAINT_PROPERTIES.has(property)) continue;
        styledProperties.add(property);
        count(declaration.slice(colon + 1).replace(/!important\s*$/i, ''));
      }
    }

    for (const attribute of PAINT_ATTRIBUTES) {
      if (styledProperties.has(attribute)) continue;
      const value = element.getAttribute(attribute);
      if (value !== null) count(value);
    }

    // Count paint declarations in embedded CSS, but never selectors.
    if (element.tagName.toLowerCase() === 'style' && element.textContent) {
      for (const block of element.textContent.matchAll(/\{([^{}]*)\}/g)) {
        for (const declaration of block[1].split(';')) {
          const colon = declaration.indexOf(':');
          if (colon === -1) continue;
          const property = declaration.slice(0, colon).trim().toLowerCase();
          if (!PAINT_PROPERTIES.has(property)) continue;
          count(declaration.slice(colon + 1).replace(/!important\s*$/i, ''));
        }
      }
    }
  }

  const colors = [...counts.entries()].map(([hex, count]) => ({
    hex,
    rgb: hexToRgb(hex)!,
    count,
  }));

  return groupColorInstances(colors, totalSamples, distanceThreshold);
};
