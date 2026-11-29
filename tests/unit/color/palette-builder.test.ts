import { describe, expect, it } from 'vitest';
import { buildEffectiveTints, buildPalette } from '../../../utils/paletteBuilder';
import { applyTintToHex } from '../../../utils/colorUtils';
import type { ColorGroup, TintSettings } from '../../../types';

const red = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 };
const darkRed = { hex: '#800000', rgb: { r: 128, g: 0, b: 0 }, count: 4 };

const group: ColorGroup = {
  id: 'g1',
  members: [red, darkRed],
  totalCount: 14,
  representativeHex: '#ff0000',
  baseHue: 0,
};

const tint: TintSettings = {
  hue: 120,
  saturation: 0,
  lightness: 0,
  hueForce: 100,
  saturationForce: 100,
  lightnessForce: 100,
};

function build(
  preserveShading: boolean,
  overrides: Record<string, string> = {},
  tintOverrides: Record<string, TintSettings> = {},
  mode: 'palette' | 'tint' = 'palette'
) {
  return buildPalette({
    enabledGroups: new Set(['g1']),
    selectedInGroup: { g1: '#ff0000' },
    colorOverrides: overrides,
    tintOverrides,
    colorGroups: [group],
    supergroups: [],
    preserveShading,
    mode,
  });
}

describe('buildPalette', () => {
  it('flattens every member to one target when preserveShading is off', () => {
    const palette = build(false, { g1: '#00ff00' });
    expect(palette).toHaveLength(2);
    expect(palette.every((entry) => entry.targetHex === '#00ff00')).toBe(true);
  });

  it('gives each member its own shaded target when preserveShading is on', () => {
    const palette = build(true, { g1: '#00ff00' });
    expect(palette).toHaveLength(2);
    expect(palette[0].targetHex).toBe('#00ff00');
    expect(palette[1].targetHex).not.toBe('#00ff00');
    expect(palette[1].hex).toBe('#800000');
  });

  it('keeps exact palette entries pointed at their own source colour', () => {
    const palette = build(true, { g1: '#00ff00' });
    expect(palette.map((entry) => entry.hex)).toEqual(['#ff0000', '#800000']);
    expect(palette[1].r).toBe(128);
  });

  it('leaves tinted groups without a target so tint is applied per member', () => {
    const palette = build(true, {}, { g1: tint }, 'tint');
    expect(palette.every((entry) => entry.targetHex === undefined)).toBe(true);
  });

  it('uses an absolute recolour for single-colour groups in tint mode', () => {
    const solo: ColorGroup = {
      id: 'solo',
      members: [red],
      totalCount: 10,
      representativeHex: '#ff0000',
      baseHue: 0,
    };
    const palette = buildPalette({
      enabledGroups: new Set(['solo']),
      selectedInGroup: { solo: '#ff0000' },
      colorOverrides: {},
      tintOverrides: { solo: tint },
      colorGroups: [solo],
      supergroups: [],
      preserveShading: true,
      mode: 'tint',
    });

    expect(palette[0].targetHex).toBe(applyTintToHex('#ff0000', 0, tint));
  });

  it('never leaks a palette override into tint mode', () => {
    const palette = build(true, { g1: '#00ff00' }, { g1: tint }, 'tint');
    expect(palette.every((entry) => entry.targetHex === undefined)).toBe(true);
  });

  it('never applies a tint in palette mode', () => {
    const palette = build(false, { g1: '#00ff00' }, { g1: tint }, 'palette');
    expect(palette.every((entry) => entry.targetHex === '#00ff00')).toBe(true);
  });

  it('creates identity tints for groups without a tint so they stay unchanged', () => {
    const tints = buildEffectiveTints({
      enabledGroups: new Set(['g1']),
      selectedInGroup: { g1: '#ff0000' },
      tintOverrides: {},
      colorGroups: [group],
      supergroups: [],
    });

    expect(tints.g1).toMatchObject({
      hue: 0,
      saturation: 0,
      lightness: 0,
      hueForce: 100,
    });
  });

  it('uses explicit and supergroup tints when present', () => {
    const explicit = buildEffectiveTints({
      enabledGroups: new Set(['g1']),
      selectedInGroup: { g1: '#ff0000' },
      tintOverrides: { g1: tint },
      colorGroups: [group],
      supergroups: [],
    });
    const fromSupergroup = buildEffectiveTints({
      enabledGroups: new Set(['g1']),
      selectedInGroup: { g1: '#ff0000' },
      tintOverrides: {},
      colorGroups: [group],
      supergroups: [{ id: 'sg', label: 'sg', memberGroupIds: ['g1'], tint }],
    });

    expect(explicit.g1).toMatchObject({ ...tint, representativeHex: '#ff0000' });
    expect(fromSupergroup.g1).toMatchObject({ ...tint, representativeHex: '#ff0000' });
  });

  it('includes manual layers represented only by a selected colour', () => {
    const palette = buildPalette({
      enabledGroups: new Set(['manual']),
      selectedInGroup: { manual: '#123456' },
      colorOverrides: {},
      tintOverrides: {},
      colorGroups: [],
      supergroups: [],
      preserveShading: true,
    });
    expect(palette).toEqual([{ r: 18, g: 52, b: 86, hex: '#123456', id: 'manual', targetHex: '#123456' }]);
  });
});
