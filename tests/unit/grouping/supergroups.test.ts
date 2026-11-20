import { describe, expect, it } from 'vitest';
import {
  addGroupToSupergroup,
  createSupergroup,
  removeGroupFromSupergroups,
} from '../../../utils/supergroupOperations';
import type { Supergroup } from '../../../types';

const sg = (id: string, memberGroupIds: string[]): Supergroup => ({
  id,
  label: id,
  memberGroupIds,
});

describe('supergroup operations', () => {
  it('moves a group out of other supergroups when adding it to a target', () => {
    const next = addGroupToSupergroup([sg('one', ['a', 'b']), sg('two', ['c', 'd'])], 'two', 'a');
    expect(next).toEqual([
      { id: 'two', label: 'two', memberGroupIds: ['c', 'd', 'a'] },
    ]);
  });

  it('does not duplicate a group already in the target', () => {
    const next = addGroupToSupergroup([sg('one', ['a', 'b'])], 'one', 'a');
    expect(next[0].memberGroupIds).toEqual(['a', 'b']);
  });

  it('moves groups into a new supergroup and disbands emptied ones', () => {
    const next = createSupergroup(
      [sg('one', ['a', 'b', 'x']), sg('two', ['c', 'd', 'y'])],
      'three',
      'Three',
      ['a', 'c']
    );
    expect(next.map((group) => group.id).sort()).toEqual(['one', 'three', 'two']);
    expect(next.find((group) => group.id === 'three')!.memberGroupIds.sort()).toEqual(['a', 'c']);
  });

  it('rejects a supergroup with fewer than two members', () => {
    const groups = [sg('one', ['a', 'b'])];
    expect(createSupergroup(groups, 'two', 'Two', ['c'])).toBe(groups);
  });

  it('removes a group and disbands supergroups with fewer than two members', () => {
    const next = removeGroupFromSupergroups([sg('one', ['a', 'b']), sg('two', ['c', 'd'])], 'a');
    expect(next).toEqual([{ id: 'two', label: 'two', memberGroupIds: ['c', 'd'] }]);
  });
});
