import { describe, expect, it } from 'vitest';
import {
  findGroupStateViolations,
  mergeGroups,
  moveColorToGroup,
  recomputeGroups,
  removeManualLayer,
  type GroupState,
} from '../../../utils/groupOperations';
import type { ColorInstance, ColorGroup, Supergroup } from '../../../types';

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
});
