import type {
  ColorGroup,
  ColorInstance,
  ImageFeature,
  PixelRegion,
  Supergroup,
  TintSettings,
} from '../types';
import { calculateGroupBaseHue, getColorDistance, hexToRgb } from './colorUtils';

export interface GroupState {
  colorGroups: ColorGroup[];
  /** Spatially connected regions; colour groups remain the coarse control. */
  regions: PixelRegion[];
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
  regions: [],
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
  colorGroups: state.colorGroups.map((group) => ({
    ...group,
    members: [...group.members],
    featureIds: [...(group.featureIds ?? [])],
    regionIds: [...(group.regionIds ?? [])],
  })),
  regions: state.regions.map((region) => ({ ...region, bbox: { ...region.bbox }, centroid: { ...region.centroid }, spans: [...region.spans] })),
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

/** Merge colour samples by hex, accumulating pixel counts (deterministic order). */
export function mergeColorInstances(
  existing: ColorInstance[],
  incoming: ColorInstance[]
): ColorInstance[] {
  const byHex = new Map<string, ColorInstance>();
  for (const color of [...existing, ...incoming]) {
    const key = color.hex.toLowerCase();
    const current = byHex.get(key);
    if (current) current.count += color.count;
    else byHex.set(key, { ...color, hex: key });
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

  state.regions = state.regions.filter((region) => !removed.has(region.colorGroupId));
  // Region ownership must not keep pointing at shapes that were deleted.
  const validRegionIds = new Set(state.regions.map((region) => region.id));
  state.colorGroups = state.colorGroups.map((group) => ({
    ...group,
    regionIds: (group.regionIds ?? []).filter((id) => validRegionIds.has(id)),
  }));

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

  const regionById = new Map(state.regions.map((region) => [region.id, region]));
  for (const region of state.regions) {
    if (!groupIds.has(region.colorGroupId)) {
      violations.push(`region ${region.id} references missing group ${region.colorGroupId}`);
    }
  }
  for (const group of state.colorGroups) {
    for (const regionId of group.regionIds ?? []) {
      const region = regionById.get(regionId);
      if (!region) {
        violations.push(`group ${group.id} references missing region ${regionId}`);
      } else if (region.colorGroupId !== group.id) {
        violations.push(`region ${regionId} is owned by ${group.id} but assigned to ${region.colorGroupId}`);
      }
    }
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

/** Move a detected feature from one colour group to another (or a new group). */
export function moveFeatureToGroup(
  source: GroupState,
  feature: ImageFeature,
  sourceGroupId: string,
  targetGroupId: string | 'new',
  options: GroupOperationOptions = {}
): GroupState {
  const state = cloneState(source);
  if (targetGroupId === sourceGroupId) return source;

  state.colorGroups = state.colorGroups.map((group) => ({
    ...group,
    featureIds: (group.featureIds ?? []).filter((id) => id !== feature.id),
  }));

  if (targetGroupId === 'new') {
    const id = (options.createId ?? defaultCreateId)();
    const rgb = hexToRgb(feature.meanHex) ?? { r: 128, g: 128, b: 128 };
    const member: ColorInstance = {
      hex: feature.meanHex,
      rgb,
      count: feature.pixelCount,
    };
    state.colorGroups = [...state.colorGroups, {
      id,
      members: [member],
      totalCount: feature.pixelCount,
      representativeHex: feature.meanHex,
      baseHue: calculateGroupBaseHue([member]),
      featureIds: [feature.id],
      regionIds: [],
      deletable: true,
    }];
    state.selectedInGroup[id] = feature.meanHex;
    state.enabledGroups.add(id);
    return state;
  }

  if (!state.colorGroups.some((group) => group.id === targetGroupId)) return source;
  state.colorGroups = state.colorGroups.map((group) =>
    group.id === targetGroupId
      ? { ...group, featureIds: [...(group.featureIds ?? []), feature.id] }
      : group
  );
  return state;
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
  let resolvedTargetId: string | undefined;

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
    resolvedTargetId = id;
    const group = makeGroup(id, [{ ...color }], color.hex);
    state.colorGroups = [...state.colorGroups, group];
    state.selectedInGroup[id] = color.hex;
    state.enabledGroups.add(id);
  } else if (state.manualLayerIds.includes(targetGroupId)) {
    resolvedTargetId = targetGroupId;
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
    resolvedTargetId = targetGroupId;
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
    // The source group disappears, but its shapes belong to the colour that
    // just moved. Re-home them instead of letting cleanupReferences delete
    // every spatial region.
    if (resolvedTargetId) {
      state.regions = state.regions.map((region) =>
        region.colorGroupId === sourceGroupId
          ? { ...region, colorGroupId: resolvedTargetId! }
          : region
      );
      const movedRegionIds = state.regions
        .filter((region) => region.colorGroupId === resolvedTargetId)
        .map((region) => region.id);
      state.colorGroups = state.colorGroups.map((group) =>
        group.id === resolvedTargetId
          ? { ...group, regionIds: [...new Set([...(group.regionIds ?? []), ...movedRegionIds])] }
          : group
      );
    }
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
  // Carry over both groups' spatial children. makeGroup builds a fresh object,
  // so without this the merged group loses all its shape thumbnails.
  merged.featureIds = [...new Set([
    ...(targetGroup?.featureIds ?? []),
    ...(sourceGroup?.featureIds ?? []),
  ])];
  merged.regionIds = [...new Set([
    ...(targetGroup?.regionIds ?? []),
    ...(sourceGroup?.regionIds ?? []),
  ])];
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

  // Merging must keep the source group's shapes, not delete them via cleanup.
  state.regions = state.regions.map((region) =>
    region.colorGroupId === sourceGroupId ? { ...region, colorGroupId: targetGroupId } : region
  );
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
  if (removedIds.length > 0) {
    const removed = new Set(removedIds);
    const survivingReps = state.colorGroups.map((group) => ({
      id: group.id,
      rgb: hexToRgb(state.selectedInGroup[group.id] || group.representativeHex || group.members[0]?.hex || ''),
    })).filter((entry): entry is { id: string; rgb: { r: number; g: number; b: number } } => entry.rgb !== null);

    state.regions = state.regions.map((region) => {
      if (!removed.has(region.colorGroupId)) return region;
      const rgb = hexToRgb(region.memberHex);
      let target = survivingReps[0]?.id;
      let best = Infinity;
      if (rgb) {
        for (const candidate of survivingReps) {
          const distance = getColorDistance(rgb, candidate.rgb);
          if (distance < best) { best = distance; target = candidate.id; }
        }
      }
      return target ? { ...region, colorGroupId: target } : region;
    });

    // Rebuild ownership from the real regions so removed groups cannot leave
    // dangling region ids behind.
    const regionIdsByGroup = new Map<string, string[]>();
    for (const region of state.regions) {
      const list = regionIdsByGroup.get(region.colorGroupId) ?? [];
      list.push(region.id);
      regionIdsByGroup.set(region.colorGroupId, list);
    }
    state.colorGroups = state.colorGroups.map((group) => ({
      ...group,
      regionIds: regionIdsByGroup.get(group.id) ?? [],
    }));
  }
  cleanupReferences(state, removedIds);

  return state;
}

export function removeManualLayer(source: GroupState, id: string): GroupState {
  if (source.colorGroups.some((group) => group.id === id)) return removeGroup(source, id);
  if (!source.manualLayerIds.includes(id)) return source;
  const state = cloneState(source);
  state.manualLayerIds = state.manualLayerIds.filter((layerId) => layerId !== id);
  return cleanupReferences(state, [id]);
}

/** Delete a real colour group created from a shape or part selection. */
export function removeGroup(source: GroupState, id: string): GroupState {
  if (!source.colorGroups.some((group) => group.id === id)) return source;
  const state = cloneState(source);
  state.colorGroups = state.colorGroups.filter((group) => group.id !== id);
  state.manualLayerIds = state.manualLayerIds.filter((layerId) => layerId !== id);
  return cleanupReferences(state, [id]);
}

/** The trash action is shared by manual palette layers and deletable groups. */
export function removeLayerOrGroup(source: GroupState, id: string): GroupState {
  return source.colorGroups.some((group) => group.id === id)
    ? removeGroup(source, id)
    : removeManualLayer(source, id);
}
