import type {
  ColorGroup,
  PaletteColor,
  RecolorMode,
  Supergroup,
  TintSettings,
} from '../types';
import { applyTintToHex, groupHasCoherentHue, hexToHsl, hexToRgb, transferColorOffset } from './colorUtils';

export const IDENTITY_TINT: TintSettings = {
  hue: 0,
  saturation: 0,
  lightness: 0,
  hueForce: 100,
  saturationForce: 100,
  lightnessForce: 100,
};

export interface BuildPaletteOptions {
  enabledGroups: Set<string>;
  selectedInGroup: Record<string, string>;
  colorOverrides: Record<string, string>;
  tintOverrides: Record<string, TintSettings>;
  colorGroups: ColorGroup[];
  supergroups: Supergroup[];
  preserveShading: boolean;
  /** Global method. Ignored settings from the other method are never applied. */
  mode?: RecolorMode;
  /** Pre-resolved tints; computed from the other options when omitted. */
  tints?: Record<string, TintSettings>;
}

/**
 * Resolve the tints actually applied in tint mode.
 *
 * Groups without an explicit/supergroup tint get an identity tint, so the
 * whole image is recoloured with one method and untinted groups stay unchanged
 * instead of falling back to palette consolidation.
 */
export function buildEffectiveTints({
  enabledGroups,
  selectedInGroup,
  tintOverrides,
  colorGroups,
  supergroups,
}: Omit<BuildPaletteOptions, 'preserveShading' | 'colorOverrides' | 'mode'>): Record<string, TintSettings> {
  const result: Record<string, TintSettings> = {};

  for (const id of enabledGroups) {
    const baseHex = selectedInGroup[id];
    if (!baseHex) continue;

    const supergroupTint = supergroups.find(
      (supergroup) => supergroup.tint && supergroup.memberGroupIds.includes(id)
    )?.tint;
    const group = colorGroups.find((candidate) => candidate.id === id);
    const representativeHex = group?.representativeHex ?? baseHex;
    // Pixel-weighted so a huge neutral fill with a few chromatic specks stays
    // neutral (distinct-member counting misclassified those groups).
    const groupHasHue = group ? groupHasCoherentHue(group.members) : false;
    const explicit = tintOverrides[id] ?? supergroupTint;
    if (explicit) {
      // Always carry the current representative so achromatic groups can be
      // tinted without a user-facing toggle.
      result[id] = { ...explicit, representativeHex, groupHasHue };
      continue;
    }

    const baseHue = groupHasHue ? (group?.baseHue ?? hexToHsl(baseHex)?.h ?? 0) : 0;
    result[id] = { ...IDENTITY_TINT, hue: baseHue, representativeHex, isIdentity: true, groupHasHue };
  }

  return result;
}

/**
 * Build the palette sent to both workers and the SVG recolorer.
 *
 * One entry per source colour is kept so exact matches map to their own
 * group. The target of each entry is:
 *
 * - an explicit override, or
 * - the group's representative when the group is untinted, or
 * - undefined when tinted, so the worker/SVG applies the tint per member.
 *
 * With `preserveShading` enabled, each member inherits the transform from the
 * group representative to the target instead of being flattened to a single
 * colour. That is what keeps folds and waves visible after recolouring.
 */
export function buildPalette({
  enabledGroups,
  selectedInGroup,
  colorOverrides,
  tintOverrides,
  colorGroups,
  supergroups,
  preserveShading,
  mode = 'palette',
  tints,
}: BuildPaletteOptions): PaletteColor[] {
  const palette: PaletteColor[] = [];
  const resolvedTints = tints ?? buildEffectiveTints({
    enabledGroups,
    selectedInGroup,
    tintOverrides,
    colorGroups,
    supergroups,
  });

  for (const id of enabledGroups) {
    const baseHex = selectedInGroup[id];
    if (!baseHex) continue;

    const group = colorGroups.find((candidate) => candidate.id === id);
    const singleColour = !group || group.members.length <= 1;
    const baseHue = group?.baseHue ?? hexToHsl(baseHex)?.h ?? 0;

    // A single global method is enforced here. Tint mode keeps per-member
    // tints only for genuinely grouped colours; a single-colour group uses an
    // absolute target because there is no internal variation to preserve.
    const explicitTarget = colorOverrides[id];
    let flatTarget: string | undefined;
    if (mode === 'palette') {
      flatTarget = explicitTarget ?? baseHex;
    } else if (singleColour) {
      const tint = resolvedTints[id] ?? { ...IDENTITY_TINT, hue: baseHue };
      flatTarget = applyTintToHex(baseHex, baseHue, tint);
    }

    addEntry(palette, id, baseHex, flatTarget, preserveShading, baseHex, explicitTarget);
    if (!group?.members) continue;

    for (const member of group.members) {
      if (member.hex.toLowerCase() === baseHex.toLowerCase()) continue;
      addEntry(palette, id, member.hex, flatTarget, preserveShading, baseHex, explicitTarget);
    }
  }

  return palette;
}

function addEntry(
  palette: PaletteColor[],
  id: string,
  sourceHex: string,
  flatTarget: string | undefined,
  preserveShading: boolean,
  representativeHex: string,
  explicitTarget: string | undefined
): void {
  const rgb = hexToRgb(sourceHex);
  if (!rgb) return;

  let targetHex = flatTarget;
  if (preserveShading && flatTarget && sourceHex.toLowerCase() !== representativeHex.toLowerCase()) {
    targetHex = explicitTarget
      ? transferColorOffset(sourceHex, representativeHex, explicitTarget)
      : transferColorOffset(sourceHex, representativeHex, flatTarget);
  }

  palette.push({ ...rgb, hex: sourceHex, id, targetHex });
}
