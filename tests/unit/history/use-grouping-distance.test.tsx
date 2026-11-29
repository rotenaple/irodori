import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGroupingDistance } from '../../../hooks/useGroupingDistance';
import {
  createEmptyGroupState,
  type GroupState,
} from '../../../utils/groupOperations';
import type { ColorInstance, ColorGroup } from '../../../types';

const red: ColorInstance = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 };
const darkRed: ColorInstance = { hex: '#aa0000', rgb: { r: 170, g: 0, b: 0 }, count: 2 };
const blue: ColorInstance = { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 };

function baseState(): GroupState {
  const groups: ColorGroup[] = [
    { id: 'a', members: [red, darkRed], totalCount: 12, representativeHex: '#ff0000', baseHue: 0 },
    { id: 'b', members: [blue], totalCount: 8, representativeHex: '#0000ff', baseHue: 240 },
  ];
  return {
    ...createEmptyGroupState(),
    colorGroups: groups,
    selectedInGroup: { a: '#ff0000', b: '#0000ff' },
    enabledGroups: new Set(['a', 'b']),
  };
}

describe('useGroupingDistance', () => {
  it('regroups the existing color list and records the new groups', () => {
    let state = baseState();
    const commit = vi.fn((updater: (current: GroupState) => GroupState) => {
      state = updater(state);
    });
    const { result } = renderHook(() => useGroupingDistance({
      fullColorList: [red, darkRed, blue],
      totalSamples: 20,
      commitGroupState: commit,
    }));

    act(() => result.current.change(255));

    expect(result.current.distance).toBe(255);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(state.colorGroups).toHaveLength(1);
    expect(state.colorGroups[0].totalCount).toBe(20);
  });

  it('keeps every significant group when a low distance produces more than ten', () => {
    const colors: ColorInstance[] = Array.from({ length: 15 }, (_, index) => {
      const value = (index * 17) % 256;
      const rgb = { r: value, g: (value + 80) % 256, b: (value + 160) % 256 };
      return {
        hex: `#${[rgb.r, rgb.g, rgb.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`,
        rgb,
        count: 10,
      };
    });
    let state = baseState();
    const commit = vi.fn((updater: (current: GroupState) => GroupState) => {
      state = updater(state);
    });
    const { result } = renderHook(() => useGroupingDistance({
      fullColorList: colors,
      totalSamples: colors.length * 10,
      commitGroupState: commit,
    }));

    act(() => result.current.change(1));

    expect(state.colorGroups.length).toBe(15);
  });

  it('updates immediately without recording history during upload', () => {
    const commit = vi.fn();
    const { result } = renderHook(() => useGroupingDistance({
      fullColorList: [],
      totalSamples: 0,
      commitGroupState: commit,
    }));

    act(() => result.current.setImmediately(15));
    expect(result.current.distance).toBe(15);
    expect(result.current.distanceRef.current).toBe(15);
    expect(commit).not.toHaveBeenCalled();
  });

  it('skips no-op changes and threshold changes with no extracted colors', () => {
    const commit = vi.fn();
    const { result } = renderHook(() => useGroupingDistance({
      fullColorList: [],
      totalSamples: 0,
      commitGroupState: commit,
    }));

    act(() => result.current.change(45));
    act(() => result.current.change(20));

    expect(result.current.distance).toBe(20);
    expect(commit).not.toHaveBeenCalled();
  });
});
