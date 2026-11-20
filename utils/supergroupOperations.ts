import type { Supergroup } from '../types';

function normalize(groups: Supergroup[]): Supergroup[] {
  return groups
    .map((group) => ({
      ...group,
      memberGroupIds: [...new Set(group.memberGroupIds)],
    }))
    .filter((group) => group.memberGroupIds.length >= 2);
}

/** Add a group to a supergroup, removing it from any other supergroup first. */
export function addGroupToSupergroup(
  supergroups: Supergroup[],
  supergroupId: string,
  groupId: string
): Supergroup[] {
  const target = supergroups.find((group) => group.id === supergroupId);
  if (!target) return supergroups;

  return normalize(
    supergroups.map((group) => {
      if (group.id === supergroupId) {
        return {
          ...group,
          memberGroupIds: [...group.memberGroupIds, groupId],
        };
      }
      return {
        ...group,
        memberGroupIds: group.memberGroupIds.filter((id) => id !== groupId),
      };
    })
  );
}

/**
 * Create a supergroup from a set of groups. Any groups already belonging to
 * another supergroup are moved here; supergroups left with fewer than two
 * members are disbanded.
 */
export function createSupergroup(
  supergroups: Supergroup[],
  id: string,
  label: string,
  groupIds: string[]
): Supergroup[] {
  const uniqueIds = [...new Set(groupIds)];
  if (uniqueIds.length < 2) return supergroups;

  const remaining = supergroups.map((group) => ({
    ...group,
    memberGroupIds: group.memberGroupIds.filter((memberId) => !uniqueIds.includes(memberId)),
  }));

  return normalize([
    ...remaining,
    { id, label, memberGroupIds: uniqueIds },
  ]);
}

/** Remove a group from any supergroup, disbanding groups below two members. */
export function removeGroupFromSupergroups(
  supergroups: Supergroup[],
  groupId: string
): Supergroup[] {
  return normalize(
    supergroups.map((group) => ({
      ...group,
      memberGroupIds: group.memberGroupIds.filter((id) => id !== groupId),
    }))
  );
}
