import type { ColorGroup, PaletteColor, TintSettings } from '../types';

export interface RecolorPlanEntry {
  /** Explicit target color. Takes precedence over tint. */
  targetHex?: string;
  /** Per-member tint transform, used when targetHex is absent. */
  tint?: TintSettings;
  /** Original group hue, used to preserve relative hue offsets while tinting. */
  baseHue: number;
}

/**
 * A source-color -> transform map. Keys are normalized six-digit lowercase
 * hex strings. Both the SVG recolorer and (eventually) the raster pipeline
 * consume this same plan.
 */
export type RecolorPlan = Map<string, RecolorPlanEntry>;

export function normalizeHex6(hex: string): string | null {
  const value = hex.trim().toLowerCase();
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }
  const long = /^#?([0-9a-f]{6})$/.exec(value);
  return long ? `#${long[1]}` : null;
}

/**
 * Build the single source of truth for recoloring from the derived palette.
 *
 * - Untinted entries already carry `targetHex` (the selected representative).
 * - Tinted entries deliberately have no `targetHex`, so each member can be
 *   tinted individually instead of collapsing the group to one flat color.
 * - Disabled groups are absent from the palette, so they are left untouched.
 */
export function buildRecolorPlan(
  palette: PaletteColor[],
  colorGroups: ColorGroup[],
  tintOverrides: Record<string, TintSettings> = {}
): RecolorPlan {
  const groupsById = new Map(colorGroups.map((group) => [group.id, group]));
  const plan: RecolorPlan = new Map();

  for (const entry of palette) {
    const sourceHex = normalizeHex6(entry.hex);
    if (!sourceHex) continue;

    const group = groupsById.get(entry.id);
    const targetHex = entry.targetHex ? normalizeHex6(entry.targetHex) ?? undefined : undefined;
    const tint = targetHex ? undefined : tintOverrides[entry.id];

    plan.set(sourceHex, {
      targetHex,
      tint,
      baseHue: group?.baseHue ?? 0,
    });
  }

  return plan;
}
