import type {
  ColorGroup,
  ColorInstance,
  Supergroup,
  TintSettings,
} from '../types';
import { calculateGroupBaseHue, getColorDistance, hexToRgb } from './colorUtils';

export interface GroupState {
  colorGroups: ColorGroup[];
  manualLayerIds: string[];
  selectedInGroup: Record<string, string>;
  enabledGroups: Set<string>;
  colorOverrides: Record<string, string>;
  tintOverrides: Record<string, TintSettings>;
  supergroups: Supergroup[];
}

export interface GroupOperationOptions {
  createId?: () => string;
}

export const createEmptyGroupState = (): GroupState => ({
  colorGroups: [],
  manualLayerIds: [],
  selectedInGroup: {},
  enabledGroups: new Set(),
  colorOverrides: {},
  tintOverrides: {},
  supergroups: [],
});

const defaultCreateId = (): string =>
  `group-${Math.random().toString(36).slice(2, 7)}`;

const cloneState = (state: GroupState): GroupState => ({
  colorGroups: state.colorGroups.map((group) => ({ ...group, members: [...group.members] })),
  manualLayerIds: [...state.manualLayerIds],
  selectedInGroup: { ...state.selectedInGroup },
  enabledGroups: new Set(state.enabledGroups),
  colorOverrides: { ...state.colorOverrides },
  tintOverrides: { ...state.tintOverrides },
  supergroups: state.supergroups.map((group) => ({ ...group, memberGroupIds: [...group.memberGroupIds] })),
});

function dedupeMembers(members: ColorInstance[]): ColorInstance[] {
  const byHex = new Map<string, ColorInstance>();
  for (const member of members) {
    const key = member.hex.toLowerCase();
    const existing = byHex.get(key);
    if (existing) {
      existing.count += member.count;
    } else {
      byHex.set(key, { ...member, hex: key });
    }
  }
  return [...byHex.values()];
}

function normalizeGroup(
  group: ColorGroup,
  preferredRepresentative?: string
): ColorGroup {
  const members = dedupeMembers(group.members);
  const totalCount = members.reduce((sum, member) => sum + member.count, 0);
  const preferred = preferredRepresentative?.toLowerCase();
  const preferredMember = preferred
    ? members.find((member) => member.hex === preferred)
    : undefined;
  const existingRepresentative = group.representativeHex?.toLowerCase();
  const existingRepresentativeMember = existingRepresentative
    ? members.find((member) => member.hex === existingRepresentative)
    : undefined;
  const fallback = members
    .slice()
    .sort((a, b) => b.count - a.count)[0]?.hex;
  const representativeHex = preferredMember?.hex
    ?? existingRepresentativeMember?.hex
    ?? fallback;

  return {
    ...group,
    members,
    totalCount,
    representativeHex,
    baseHue: members.length > 0
      ? calculateGroupBaseHue(members)
      : group.baseHue,
  };
}

function makeGroup(
  id: string,
  members: ColorInstance[],
  representativeHex: string
): ColorGroup {
  return normalizeGroup({
    id,
    members,
    totalCount: 0,
    representativeHex,
    baseHue: calculateGroupBaseHue(members),
  }, representativeHex);
}

/** Remove every reference to groups/layers that no longer exist. */
function cleanupReferences(state: GroupState, removedIds: string[]): GroupState {
  if (removedIds.length === 0) return state;
  const removed = new Set(removedIds);

  for (const id of removed) {
    state.selectedInGroup = { ...state.selectedInGroup };
    delete state.selectedInGroup[id];
    delete state.colorOverrides[id];
    delete state.tintOverrides[id];
    state.enabledGroups.delete(id);
  }

  state.supergroups = state.supergroups
    .map((group) => ({
      ...group,
      memberGroupIds: group.memberGroupIds.filter((id) => !removed.has(id)),
    }))
    .filter((group) => group.memberGroupIds.length >= 2);

  return state;
}

/** Return a list of invariant violations; empty means the state is valid. */
export function findGroupStateViolations(state: GroupState): string[] {
  const violations: string[] = [];
  const groupIds = new Set<string>();
  const manualIds = new Set(state.manualLayerIds);
  const allLayerIds = new Set<string>();

  for (const group of state.colorGroups) {
    if (groupIds.has(group.id)) violations.push(`duplicate group id: ${group.id}`);
    groupIds.add(group.id);
    allLayerIds.add(group.id);

    const total = group.members.reduce((sum, member) => sum + member.count, 0);
    if (total !== group.totalCount) {
      violations.push(`group ${group.id} totalCount ${group.totalCount} != ${total}`);
    }

    const memberHexes = new Set<string>();
    for (const member of group.members) {
      const hex = member.hex.toLowerCase();
      if (memberHexes.has(hex)) violations.push(`group ${group.id} duplicate member ${hex}`);
      memberHexes.add(hex);
    }
  }

  for (const id of manualIds) {
    if (groupIds.has(id)) violations.push(`manual layer ${id} is also a color group`);
    allLayerIds.add(id);
  }

  for (const id of state.enabledGroups) {
    if (!allLayerIds.has(id)) violations.push(`enabled id does not exist: ${id}`);
  }
  for (const id of Object.keys(state.selectedInGroup)) {
    if (!allLayerIds.has(id)) violations.push(`selected id does not exist: ${id}`);
  }
  for (const id of Object.keys(state.colorOverrides)) {
    if (!allLayerIds.has(id)) violations.push(`color override id does not exist: ${id}`);
  }
  for (const id of Object.keys(state.tintOverrides)) {
    if (!allLayerIds.has(id)) violations.push(`tint override id does not exist: ${id}`);
  }

  const supergroupMembership = new Map<string, string>();
  for (const supergroup of state.supergroups) {
    if (supergroup.memberGroupIds.length < 2) {
      violations.push(`supergroup ${supergroup.id} has fewer than 2 members`);
    }
    const seen = new Set<string>();
    for (const id of supergroup.memberGroupIds) {
      if (!groupIds.has(id)) violations.push(`supergroup ${supergroup.id} references missing group ${id}`);
      if (seen.has(id)) violations.push(`supergroup ${supergroup.id} repeats group ${id}`);
      seen.add(id);
      const other = supergroupMembership.get(id);
      if (other) violations.push(`group ${id} is in both ${other} and ${supergroup.id}`);
      supergroupMembership.set(id, supergroup.id);
    }
  }

  return violations;
}

export function moveColorToGroup(
  source: GroupState,
  colorHex: string,
  sourceGroupId: string,
  targetGroupId: string | 'new',
  options: GroupOperationOptions = {}
): GroupState {
  const state = cloneState(source);
  const sourceGroup = state.colorGroups.find((group) => group.id === sourceGroupId);
  if (!sourceGroup) return source;

  const color = sourceGroup.members.find(
    (member) => member.hex.toLowerCase() === colorHex.toLowerCase()
  );
  if (!color) return source;
  if (targetGroupId === sourceGroupId) return source;

  const remainingMembers = sourceGroup.members.filter(
    (member) => member.hex.toLowerCase() !== color.hex.toLowerCase()
  );
  let sourceRemoved = false;

  if (remainingMembers.length === 0) {
    state.colorGroups = state.colorGroups.filter((group) => group.id !== sourceGroupId);
    sourceRemoved = true;
  } else {
    state.colorGroups = state.colorGroups.map((group) => {
      if (group.id !== sourceGroupId) return group;
      const normalized = normalizeGroup(
        { ...group, members: remainingMembers },
        state.selectedInGroup[sourceGroupId]
      );
      state.selectedInGroup[sourceGroupId] = normalized.representativeHex!;
      return normalized;
    });
  }

  if (targetGroupId === 'new') {
    const id = (options.createId ?? defaultCreateId)();
    const group = makeGroup(id, [{ ...color }], color.hex);
    state.colorGroups = [...state.colorGroups, group];
    state.selectedInGroup[id] = color.hex;
    state.enabledGroups.add(id);
  } else if (state.manualLayerIds.includes(targetGroupId)) {
    const targetHex = state.selectedInGroup[targetGroupId] || '#ffffff';
    const targetRgb = hexToRgb(targetHex);
    if (!targetRgb) return source;

    const manualMember: ColorInstance = { hex: targetHex, count: 0, rgb: targetRgb };
    const group = makeGroup(targetGroupId, [manualMember, { ...color }], targetHex);
    state.colorGroups = [
      ...state.colorGroups.filter((existing) => existing.id !== targetGroupId),
      group,
    ];
    state.manualLayerIds = state.manualLayerIds.filter((id) => id !== targetGroupId);
    state.selectedInGroup[targetGroupId] = targetHex;
    state.enabledGroups.add(targetGroupId);
  } else {
    const targetGroup = state.colorGroups.find((group) => group.id === targetGroupId);
    if (!targetGroup) return source;

    const merged = normalizeGroup(
      { ...targetGroup, members: [...targetGroup.members, { ...color }] },
      state.selectedInGroup[targetGroupId] || targetGroup.representativeHex
    );
    state.colorGroups = state.colorGroups.map((group) =>
      group.id === targetGroupId ? merged : group
    );
  }

  if (sourceRemoved) {
    cleanupReferences(state, [sourceGroupId]);
  }

  return state;
}

export function mergeGroups(
  source: GroupState,
  sourceGroupId: string,
  targetGroupId: string,
  _options: GroupOperationOptions = {}
): GroupState {
  if (sourceGroupId === targetGroupId) return source;

  const state = cloneState(source);
  const sourceGroup = state.colorGroups.find((group) => group.id === sourceGroupId);
  const targetGroup = state.colorGroups.find((group) => group.id === targetGroupId);
  const sourceIsManual = state.manualLayerIds.includes(sourceGroupId);
  const targetIsManual = state.manualLayerIds.includes(targetGroupId);

  if (!sourceGroup && !sourceIsManual) return source;
  if (!targetGroup && !targetIsManual) return source;

  let targetMembers: ColorInstance[];
  let preferredTarget: string;

  if (targetGroup) {
    targetMembers = [...targetGroup.members];
    preferredTarget = state.selectedInGroup[targetGroupId]
      || targetGroup.representativeHex
      || targetGroup.members[0]?.hex
      || '#000000';
  } else {
    const targetHex = state.selectedInGroup[targetGroupId] || '#ffffff';
    const rgb = hexToRgb(targetHex);
    if (!rgb) return source;
    targetMembers = [{ hex: targetHex, count: 0, rgb }];
    preferredTarget = targetHex;
  }

  if (sourceGroup) {
    targetMembers = [...targetMembers, ...sourceGroup.members];
  } else {
    const sourceHex = state.selectedInGroup[sourceGroupId] || '#ffffff';
    const rgb = hexToRgb(sourceHex);
    if (!rgb) return source;
    targetMembers = [...targetMembers, { hex: sourceHex, count: 0, rgb }];
  }

  const merged = makeGroup(targetGroupId, targetMembers, preferredTarget);
  const targetExists = state.colorGroups.some((group) => group.id === targetGroupId);

  state.colorGroups = state.colorGroups
    .filter((group) => group.id !== sourceGroupId)
    .map((group) => (group.id === targetGroupId ? merged : group));
  if (!targetExists) state.colorGroups.push(merged);
  state.manualLayerIds = state.manualLayerIds.filter(
    (id) => id !== sourceGroupId && id !== targetGroupId
  );

  state.selectedInGroup = { ...state.selectedInGroup, [targetGroupId]: merged.representativeHex! };
  delete state.selectedInGroup[sourceGroupId];

  const wasEnabled = state.enabledGroups.has(sourceGroupId) || state.enabledGroups.has(targetGroupId);
  state.enabledGroups.delete(sourceGroupId);
  if (wasEnabled) state.enabledGroups.add(targetGroupId);

  if (!state.colorOverrides[targetGroupId] && state.colorOverrides[sourceGroupId]) {
    state.colorOverrides[targetGroupId] = state.colorOverrides[sourceGroupId];
  }
  delete state.colorOverrides[sourceGroupId];

  if (!state.tintOverrides[targetGroupId] && state.tintOverrides[sourceGroupId]) {
    state.tintOverrides[targetGroupId] = state.tintOverrides[sourceGroupId];
  }
  delete state.tintOverrides[sourceGroupId];

  cleanupReferences(state, [sourceGroupId]);

  return state;
}

export function recomputeGroups(
  source: GroupState,
  fullColorList: ColorInstance[]
): GroupState {
  // Kept as a separate function (rather than an action) because it needs the
  // original full color list in addition to the current group state.

  if (fullColorList.length === 0 || source.colorGroups.length === 0) return source;

  const state = cloneState(source);
  const representatives = state.colorGroups
    .map((group) => {
      const hex = state.selectedInGroup[group.id] || group.representativeHex || group.members[0]?.hex;
      const rgb = hex ? hexToRgb(hex) : null;
      return rgb ? { id: group.id, rgb } : null;
    })
    .filter((entry): entry is { id: string; rgb: { r: number; g: number; b: number } } => entry !== null);

  if (representatives.length === 0) return source;

  const nextGroups = state.colorGroups.map((group) => ({
    ...group,
    members: [] as ColorInstance[],
    totalCount: 0,
  }));

  for (const color of fullColorList) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    representatives.forEach((representative, index) => {
      const distance = getColorDistance(color.rgb, representative.rgb);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    const group = nextGroups[bestIndex];
    group.members.push({ ...color });
    group.totalCount += color.count;
  }

  const previousIds = new Set(state.colorGroups.map((group) => group.id));
  state.colorGroups = nextGroups
    .map((group) => normalizeGroup(group, state.selectedInGroup[group.id]))
    .filter((group) => group.members.length > 0);

  const keptIds = new Set(state.colorGroups.map((group) => group.id));
  const removedIds = [...previousIds].filter((id) => !keptIds.has(id));
  cleanupReferences(state, removedIds);

  return state;
}

export function removeManualLayer(source: GroupState, id: string): GroupState {
  if (!source.manualLayerIds.includes(id)) return source;
  const state = cloneState(source);
  state.manualLayerIds = state.manualLayerIds.filter((layerId) => layerId !== id);
  return cleanupReferences(state, [id]);
}
