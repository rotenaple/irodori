import { describe, expect, it } from 'vitest';
import {
  findGroupStateViolations,
  mergeGroups,
  moveColorToGroup,
  moveFeatureToGroup,
  recomputeGroups,
  removeLayerOrGroup,
  removeManualLayer,
  mergeColorInstances,
  type GroupState,
} from '../../../utils/groupOperations';
import type { ColorInstance, ColorGroup, ImageFeature, Supergroup } from '../../../types';

describe('mergeColorInstances', () => {
  it('accumulates counts for colours shared by a selection and a group', () => {
    const merged = mergeColorInstances(
      [{ hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 }],
      [
        { hex: '#FF0000', rgb: { r: 255, g: 0, b: 0 }, count: 4 },
        { hex: '#00ff00', rgb: { r: 0, g: 255, b: 0 }, count: 2 },
      ]
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ hex: '#ff0000', count: 14 });
    expect(merged[1]).toMatchObject({ hex: '#00ff00', count: 2 });
  });
});

const red: ColorInstance = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 };
const darkRed: ColorInstance = { hex: '#aa0000', rgb: { r: 170, g: 0, b: 0 }, count: 2 };
const blue: ColorInstance = { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 };

function group(id: string, members: ColorInstance[], representativeHex = members[0].hex): ColorGroup {
  return {
    id,
    members,
    totalCount: members.reduce((sum, member) => sum + member.count, 0),
    representativeHex,
    baseHue: 0,
  };
}

function supergroup(id: string, memberGroupIds: string[]): Supergroup {
  return { id, label: id, memberGroupIds };
}

function baseState(): GroupState {
  return {
    colorGroups: [
      group('a', [red, darkRed], '#ff0000'),
      group('b', [blue], '#0000ff'),
    ],
    regions: [],
    manualLayerIds: ['manual-1'],
    selectedInGroup: {
      a: '#ff0000',
      b: '#0000ff',
      'manual-1': '#00ff00',
    },
    enabledGroups: new Set(['a', 'b', 'manual-1']),
    colorOverrides: {},
    tintOverrides: {},
    supergroups: [supergroup('sg', ['a', 'b'])],
  };
}

function expectValid(state: GroupState) {
  expect(findGroupStateViolations(state)).toEqual([]);
}

describe('group operations', () => {
  it('moves a color between regular groups and recalculates totals', () => {
    const state = baseState();
    const next = moveColorToGroup(state, darkRed.hex, 'a', 'b');

    expectValid(next);
    const a = next.colorGroups.find((g) => g.id === 'a')!;
    const b = next.colorGroups.find((g) => g.id === 'b')!;
    expect(a.members.map((m) => m.hex)).toEqual(['#ff0000']);
    expect(a.totalCount).toBe(10);
    expect(b.members.map((m) => m.hex)).toEqual(['#0000ff', '#aa0000']);
    expect(b.totalCount).toBe(10);
  });

  it('recalculates a source representative if the representative was moved', () => {
    const state = baseState();
    const next = moveColorToGroup(state, red.hex, 'a', 'b');

    expectValid(next);
    const a = next.colorGroups.find((g) => g.id === 'a')!;
    expect(a.representativeHex).toBe('#aa0000');
    expect(next.selectedInGroup.a).toBe('#aa0000');
  });

  it('removes an emptied group and cleans every reference', () => {
    const state = baseState();
    state.colorOverrides.b = '#123456';
    state.tintOverrides.b = {
      hue: 10, saturation: 0, lightness: 0,
      hueForce: 100, saturationForce: 100, lightnessForce: 100,
    };
    const next = moveColorToGroup(state, blue.hex, 'b', 'a');

    expectValid(next);
    expect(next.colorGroups.some((g) => g.id === 'b')).toBe(false);
    expect(next.enabledGroups.has('b')).toBe(false);
    expect(next.selectedInGroup.b).toBeUndefined();
    expect(next.colorOverrides.b).toBeUndefined();
    expect(next.tintOverrides.b).toBeUndefined();
    expect(next.supergroups).toEqual([]);
  });

  it('moves a color into a manual layer and converts it into a group', () => {
    const state = baseState();
    const next = moveColorToGroup(state, blue.hex, 'b', 'manual-1');

    expectValid(next);
    expect(next.manualLayerIds).toEqual([]);
    const converted = next.colorGroups.find((g) => g.id === 'manual-1')!;
    expect(converted.members.map((m) => m.hex).sort()).toEqual(['#0000ff', '#00ff00']);
    expect(next.selectedInGroup['manual-1']).toBe('#00ff00');
    expect(next.enabledGroups.has('manual-1')).toBe(true);
    expect(next.colorGroups.some((g) => g.id === 'b')).toBe(false);
  });

  it('merges a manual layer into a regular group without leaving a ghost layer', () => {
    const state = baseState();
    const next = mergeGroups(state, 'manual-1', 'a');

    expectValid(next);
    expect(next.manualLayerIds).toEqual([]);
    const a = next.colorGroups.find((g) => g.id === 'a')!;
    expect(a.members.some((m) => m.hex === '#00ff00')).toBe(true);
    expect(next.enabledGroups.has('manual-1')).toBe(false);
    expect(next.selectedInGroup['manual-1']).toBeUndefined();
  });

  it('merges a regular group into a manual layer and cleans supergroup references', () => {
    const state = baseState();
    const next = mergeGroups(state, 'b', 'manual-1');

    expectValid(next);
    expect(next.colorGroups.some((g) => g.id === 'b')).toBe(false);
    expect(next.manualLayerIds).toEqual([]);
    const merged = next.colorGroups.find((g) => g.id === 'manual-1')!;
    expect(merged.members.some((m) => m.hex === '#0000ff')).toBe(true);
    expect(merged.members.some((m) => m.hex === '#00ff00')).toBe(true);
    expect(next.supergroups).toEqual([]);
  });

  it('merges two manual layers into a new regular group', () => {
    const state = baseState();
    state.manualLayerIds.push('manual-2');
    state.selectedInGroup['manual-2'] = '#0000ff';
    state.enabledGroups.add('manual-2');

    const next = mergeGroups(state, 'manual-1', 'manual-2');

    expectValid(next);
    expect(next.manualLayerIds).toEqual([]);
    const merged = next.colorGroups.find((g) => g.id === 'manual-2')!;
    expect(merged.members.map((m) => m.hex).sort()).toEqual(['#0000ff', '#00ff00']);
    expect(next.selectedInGroup['manual-2']).toBe('#0000ff');
  });

  it('preserves a target override and transfers a source override only when needed', () => {
    const state = baseState();
    state.colorOverrides.a = '#111111';
    state.colorOverrides.b = '#222222';
    const next = mergeGroups(state, 'b', 'a');

    expectValid(next);
    expect(next.colorOverrides.a).toBe('#111111');
    expect(next.colorOverrides.b).toBeUndefined();

    const second = baseState();
    second.colorOverrides.b = '#222222';
    const transferred = mergeGroups(second, 'b', 'a');
    expectValid(transferred);
    expect(transferred.colorOverrides.a).toBe('#222222');
  });

  it('keeps spatial children when groups are merged', () => {
    const state = baseState();
    state.colorGroups[0].featureIds = ['part-a', 'part-b'];
    state.colorGroups[0].regionIds = ['region-a'];
    state.colorGroups[1].featureIds = ['part-c'];
    state.colorGroups[1].regionIds = ['region-b'];
    state.regions = [
      {
        id: 'region-a', label: 1, colorGroupId: 'a', memberHex: '#ff0000',
        bbox: { x0: 0, y0: 0, x1: 0, y1: 0 }, centroid: { x: 0, y: 0 },
        pixelCount: 1, spans: [{ y: 0, x0: 0, x1: 0 }],
      },
      {
        id: 'region-b', label: 2, colorGroupId: 'b', memberHex: '#0000ff',
        bbox: { x0: 1, y0: 0, x1: 1, y1: 0 }, centroid: { x: 1, y: 0 },
        pixelCount: 1, spans: [{ y: 0, x0: 1, x1: 1 }],
      },
    ];

    const next = mergeGroups(state, 'b', 'a');

    expectValid(next);
    expect(next.colorGroups).toHaveLength(1);
    expect(next.colorGroups[0].featureIds).toEqual(['part-a', 'part-b', 'part-c']);
    expect(next.colorGroups[0].regionIds).toEqual(['region-a', 'region-b']);
    expect(next.regions.map((region) => region.colorGroupId)).toEqual(['a', 'a']);
  });

  it('recompute removes groups that no longer receive colors and cleans references', () => {
    const state = baseState();
    state.selectedInGroup.a = '#ff0000';
    state.selectedInGroup.b = '#ff0000'; // both representatives are now identical
    state.colorOverrides.b = '#123456';

    const next = recomputeGroups(state, [red, darkRed]);

    expectValid(next);
    expect(next.colorGroups.map((g) => g.id)).toEqual(['a']);
    expect(next.colorGroups[0].totalCount).toBe(12);
    expect(next.enabledGroups.has('b')).toBe(false);
    expect(next.selectedInGroup.b).toBeUndefined();
    expect(next.colorOverrides.b).toBeUndefined();
    expect(next.supergroups).toEqual([]);
  });

  it('removing a manual layer cleans its state', () => {
    const state = baseState();
    state.colorOverrides['manual-1'] = '#abcdef';
    const next = removeManualLayer(state, 'manual-1');

    expectValid(next);
    expect(next.manualLayerIds).toEqual([]);
    expect(next.enabledGroups.has('manual-1')).toBe(false);
    expect(next.selectedInGroup['manual-1']).toBeUndefined();
    expect(next.colorOverrides['manual-1']).toBeUndefined();
  });

  it('creates a deletable feature group without polluting manual layers', () => {
    const state = baseState();
    const feature: ImageFeature = {
      id: 'feature-1',
      spans: [{ y: 0, x0: 0, x1: 4 }],
      bbox: { x0: 0, y0: 0, x1: 4, y1: 0 },
      centroid: { x: 2, y: 0 },
      pixelCount: 5,
      meanHex: '#ff0000',
      touchesBorder: false,
      area: 'top',
    };
    const next = moveFeatureToGroup(state, feature, 'a', 'new');
    const created = next.colorGroups[next.colorGroups.length - 1];

    expectValid(next);
    expect(created.deletable).toBe(true);
    expect(created.featureIds).toEqual(['feature-1']);
    expect(next.manualLayerIds).toEqual(state.manualLayerIds);
  });

  it('deletes a real shape group and its regions', () => {
    const state = baseState();
    state.colorGroups[0].deletable = true;
    state.colorGroups[0].regionIds = ['region-a'];
    state.regions = [{
      id: 'region-a', label: 1, colorGroupId: 'a', memberHex: '#ff0000',
      bbox: { x0: 0, y0: 0, x1: 0, y1: 0 }, centroid: { x: 0, y: 0 },
      pixelCount: 1, spans: [{ y: 0, x0: 0, x1: 0 }],
    }];
    const next = removeLayerOrGroup(state, 'a');

    expectValid(next);
    expect(next.colorGroups.some((group) => group.id === 'a')).toBe(false);
    expect(next.regions).toEqual([]);
    expect(next.enabledGroups.has('a')).toBe(false);
  });

  it('re-homes the last colour move instead of deleting its shapes', () => {
    const state = baseState();
    state.colorGroups[1].regionIds = ['region-b'];
    state.regions = [{
      id: 'region-b', label: 1, colorGroupId: 'b', memberHex: '#0000ff',
      bbox: { x0: 0, y0: 0, x1: 0, y1: 0 }, centroid: { x: 0, y: 0 },
      pixelCount: 1, spans: [{ y: 0, x0: 0, x1: 0 }],
    }];

    const next = moveColorToGroup(state, '#0000ff', 'b', 'a');

    expectValid(next);
    expect(next.colorGroups.some((group) => group.id === 'b')).toBe(false);
    expect(next.regions[0].colorGroupId).toBe('a');
    expect(next.colorGroups.find((group) => group.id === 'a')?.regionIds).toContain('region-b');
  });
});
