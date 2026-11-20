import { useCallback, useRef, useState } from 'react';
import type { ColorInstance } from '../types';
import {
  calculateGroupBaseHue,
  groupColorInstances,
} from '../utils/colorUtils';
import type { GroupState } from '../utils/groupOperations';

interface UseGroupingDistanceOptions {
  fullColorList: ColorInstance[];
  totalSamples: number;
  commitGroupState: (updater: (current: GroupState) => GroupState) => void;
  initialDistance?: number;
}

export interface GroupingDistanceController {
  distance: number;
  distanceRef: React.MutableRefObject<number>;
  change: (distance: number) => void;
  setImmediately: (distance: number) => void;
}

/**
 * Owns the grouping threshold and the regroup operation. Extraction uses the
 * ref so a threshold change never triggers a full image re-analysis.
 */
export function useGroupingDistance({
  fullColorList,
  totalSamples,
  commitGroupState,
  initialDistance = 45,
}: UseGroupingDistanceOptions): GroupingDistanceController {
  const [distance, setDistance] = useState(initialDistance);
  const distanceRef = useRef(initialDistance);

  const setImmediately = useCallback((value: number) => {
    distanceRef.current = value;
    setDistance(value);
  }, []);

  const change = useCallback((value: number) => {
    if (value === distanceRef.current) return;
    distanceRef.current = value;
    setDistance(value);
    if (fullColorList.length === 0) return;

    const result = groupColorInstances(fullColorList, totalSamples, value);
    const nextGroups = result.groups.slice(0, 10).map((group) => ({
      ...group,
      representativeHex: group.members[0]?.hex,
      baseHue: calculateGroupBaseHue(group.members),
    }));

    commitGroupState((prev) => {
      const previousIds = new Set(prev.colorGroups.map((group) => group.id));
      const validIds = new Set([...nextGroups.map((group) => group.id), ...prev.manualLayerIds]);
      const nextSelected = { ...prev.selectedInGroup };
      const nextEnabled = new Set(prev.enabledGroups);
      const nextOverrides = { ...prev.colorOverrides };
      const nextTints = { ...prev.tintOverrides };

      for (const group of nextGroups) {
        if (!nextSelected[group.id]) nextSelected[group.id] = group.representativeHex!;
        if (!previousIds.has(group.id)) nextEnabled.add(group.id);
      }

      for (const id of Object.keys(nextSelected)) {
        if (!validIds.has(id)) delete nextSelected[id];
      }
      for (const id of Array.from(nextEnabled)) {
        if (!validIds.has(id)) nextEnabled.delete(id);
      }
      for (const id of Object.keys(nextOverrides)) {
        if (!validIds.has(id)) delete nextOverrides[id];
      }
      for (const id of Object.keys(nextTints)) {
        if (!validIds.has(id)) delete nextTints[id];
      }

      const nextSupergroups = prev.supergroups
        .map((supergroup) => ({
          ...supergroup,
          memberGroupIds: supergroup.memberGroupIds.filter((id) => validIds.has(id)),
        }))
        .filter((supergroup) => supergroup.memberGroupIds.length >= 2);

      return {
        ...prev,
        colorGroups: nextGroups,
        selectedInGroup: nextSelected,
        enabledGroups: nextEnabled,
        colorOverrides: nextOverrides,
        tintOverrides: nextTints,
        supergroups: nextSupergroups,
      };
    });
  }, [fullColorList, totalSamples, commitGroupState]);

  return { distance, distanceRef, change, setImmediately };
}
