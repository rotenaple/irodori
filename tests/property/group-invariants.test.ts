import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  findGroupStateViolations,
  mergeGroups,
  moveColorToGroup,
  recomputeGroups,
  removeManualLayer,
  type GroupState,
} from '../../utils/groupOperations';
import type { ColorInstance, ColorGroup, Supergroup } from '../../types';

const colors: ColorInstance[] = [
  { hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 10 },
  { hex: '#aa0000', rgb: { r: 170, g: 0, b: 0 }, count: 2 },
  { hex: '#0000ff', rgb: { r: 0, g: 0, b: 255 }, count: 8 },
  { hex: '#00ff00', rgb: { r: 0, g: 255, b: 0 }, count: 3 },
];

const colorHexes = colors.map((color) => color.hex);

function group(id: string, members: ColorInstance[]): ColorGroup {
  return {
    id,
    members,
    totalCount: members.reduce((sum, member) => sum + member.count, 0),
    representativeHex: members[0].hex,
    baseHue: 0,
  };
}

function baseState(): GroupState {
  return {
    colorGroups: [
      group('a', [colors[0], colors[1]]),
      group('b', [colors[2]]),
    ],
    regions: [],
    manualLayerIds: ['manual-1'],
    selectedInGroup: {
      a: colors[0].hex,
      b: colors[2].hex,
      'manual-1': colors[3].hex,
    },
    enabledGroups: new Set(['a', 'b', 'manual-1']),
    colorOverrides: {},
    tintOverrides: {},
    supergroups: [{ id: 'sg', label: 'sg', memberGroupIds: ['a', 'b'] } as Supergroup],
  };
}

type Action =
  | { type: 'move'; colorHex: string; source: string; target: string }
  | { type: 'merge'; source: string; target: string }
  | { type: 'recompute' }
  | { type: 'remove-manual'; id: string };

const ids = ['a', 'b', 'manual-1', 'new'];
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    type: fc.constant('move' as const),
    colorHex: fc.constantFrom(...colorHexes),
    source: fc.constantFrom(...ids),
    target: fc.constantFrom(...ids),
  }),
  fc.record({
    type: fc.constant('merge' as const),
    source: fc.constantFrom(...ids),
    target: fc.constantFrom(...ids),
  }),
  fc.record({ type: fc.constant('recompute' as const) }),
  fc.record({
    type: fc.constant('remove-manual' as const),
    id: fc.constantFrom('manual-1'),
  })
);

describe('group operations invariants', () => {
  it('holds after arbitrary action sequences', () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 30 }), (actions) => {
        let state = baseState();
        let generated = 0;
        const createId = () => `generated-${generated++}`;

        for (const action of actions) {
          switch (action.type) {
            case 'move':
              state = moveColorToGroup(
                state,
                action.colorHex,
                action.source,
                action.target,
                { createId }
              );
              break;
            case 'merge':
              state = mergeGroups(state, action.source, action.target, { createId });
              break;
            case 'recompute':
              state = recomputeGroups(state, colors);
              break;
            case 'remove-manual':
              state = removeManualLayer(state, action.id);
              break;
          }

          const violations = findGroupStateViolations(state);
          if (violations.length > 0) {
            throw new Error(`${action.type} left violations: ${violations.join('; ')}`);
          }
        }

        expect(findGroupStateViolations(state)).toEqual([]);
      }),
      { numRuns: 100 }
    );
  });
});
