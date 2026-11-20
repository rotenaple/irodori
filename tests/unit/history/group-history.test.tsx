import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  createHistory,
  historyReducer,
  HISTORY_LIMIT,
} from '../../../utils/groupHistory';
import { useGroupHistory } from '../../../hooks/useGroupHistory';
import {
  createEmptyGroupState,
  mergeGroups,
  type GroupState,
} from '../../../utils/groupOperations';
import type { ColorInstance, ColorGroup } from '../../../types';

function stateWithGroups(): GroupState {
  const red: ColorInstance = { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 };
  const blue: ColorInstance = { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 };
  const groups: ColorGroup[] = [
    { id: 'a', members: [red], totalCount: 10, representativeHex: '#ff0000', baseHue: 0 },
    { id: 'b', members: [blue], totalCount: 8, representativeHex: '#0000ff', baseHue: 240 },
  ];
  return {
    ...createEmptyGroupState(),
    colorGroups: groups,
    selectedInGroup: { a: '#ff0000', b: '#0000ff' },
    enabledGroups: new Set(['a', 'b']),
  };
}

describe('group history reducer', () => {
  it('records commits, undoes, and redoes them', () => {
    const initial = createHistory(stateWithGroups());
    const committed = historyReducer(initial, {
      type: 'commit',
      updater: (state) => ({ ...state, enabledGroups: new Set(['a']) }),
    });

    expect(committed.past).toHaveLength(1);
    expect(committed.present.enabledGroups.has('b')).toBe(false);

    const undone = historyReducer(committed, { type: 'undo' });
    expect(undone.present.enabledGroups.has('b')).toBe(true);
    expect(undone.future).toHaveLength(1);

    const redone = historyReducer(undone, { type: 'redo' });
    expect(redone.present.enabledGroups.has('b')).toBe(false);
  });

  it('clears the redo branch after a new commit', () => {
    const initial = createHistory(stateWithGroups());
    const one = historyReducer(initial, {
      type: 'commit',
      updater: (state) => ({ ...state, enabledGroups: new Set(['a']) }),
    });
    const undone = historyReducer(one, { type: 'undo' });
    const branched = historyReducer(undone, {
      type: 'commit',
      updater: (state) => ({ ...state, enabledGroups: new Set(['b']) }),
    });

    expect(branched.future).toHaveLength(0);
    expect(branched.present.enabledGroups.has('a')).toBe(false);
  });

  it('reset clears both directions of history', () => {
    const initial = createHistory(stateWithGroups());
    const committed = historyReducer(initial, {
      type: 'commit',
      updater: (state) => ({ ...state, enabledGroups: new Set<string>() }),
    });
    const reset = historyReducer(committed, { type: 'reset', next: stateWithGroups() });

    expect(reset.past).toHaveLength(0);
    expect(reset.future).toHaveLength(0);
  });

  it('caps the undo stack', () => {
    let history = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 10; i++) {
      history = historyReducer(history, { type: 'commit', updater: () => i });
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('useGroupHistory', () => {
  it('undoes a real group merge and redoes it', () => {
    const initial = stateWithGroups();
    const { result } = renderHook(() => useGroupHistory(initial));

    expect(result.current.state.colorGroups).toHaveLength(2);
    act(() => {
      result.current.commit((state) => mergeGroups(state, 'b', 'a'));
    });

    expect(result.current.state.colorGroups).toHaveLength(1);
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.state.colorGroups).toHaveLength(2);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.state.colorGroups).toHaveLength(1);
  });

  it('does not record no-op commits', () => {
    const { result } = renderHook(() => useGroupHistory(stateWithGroups()));
    act(() => {
      result.current.commit((state) => state);
    });
    expect(result.current.canUndo).toBe(false);
  });
});
