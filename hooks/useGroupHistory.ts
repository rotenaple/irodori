import { useCallback, useReducer } from 'react';
import { createHistory, historyReducer } from '../utils/groupHistory';
import type { GroupState } from '../utils/groupOperations';

export interface GroupHistory {
  state: GroupState;
  commit: (updater: (current: GroupState) => GroupState) => void;
  reset: (next: GroupState) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useGroupHistory(initial: GroupState): GroupHistory {
  const [history, dispatch] = useReducer(
    historyReducer<GroupState>,
    initial,
    createHistory
  );

  const commit = useCallback((updater: (current: GroupState) => GroupState) => {
    dispatch({ type: 'commit', updater });
  }, []);

  const reset = useCallback((next: GroupState) => {
    dispatch({ type: 'reset', next });
  }, []);

  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  return {
    state: history.present,
    commit,
    reset,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
