import { useCallback, useRef, useState } from 'react';
import type { ColorInstance, ImageFeature, PixelRegion } from '../types';
import {
  calculateGroupBaseHue,
  groupColorInstances,
  hexToRgb,
} from '../utils/colorUtils';
import { perceptualDistSq } from '../utils/processing/distance';
import type { GroupState } from '../utils/groupOperations';

interface UseGroupingDistanceOptions {
  fullColorList: ColorInstance[];
  totalSamples: number;
  features?: ImageFeature[];
  regions?: PixelRegion[];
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
  features = [],
  regions = [],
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
    // No hard cap: at low grouping distances a detailed image can legitimately
    // produce many significant colour groups, and dropping the tail would make
    // those colours silently unrecolourable.
    const nextGroups = result.groups.map((group) => ({
      ...group,
      representativeHex: group.members[0]?.hex,
      baseHue: calculateGroupBaseHue(group.members),
    }));

    const nextRepresentatives = nextGroups.map((group) => ({
      id: group.id,
      rgb: hexToRgb(group.representativeHex ?? group.members[0]?.hex ?? ''),
    }));

    commitGroupState((prev) => {
      const nearestGroup = (hex?: string): string | undefined => {
        const rgb = hexToRgb(hex ?? '');
        if (!rgb || nextGroups.length === 0) return nextGroups[0]?.id;
        let best = Infinity;
        let bestId: string | undefined;
        for (const candidate of nextRepresentatives) {
          if (!candidate.rgb) continue;
          const distance = perceptualDistSq(
            rgb.r, rgb.g, rgb.b,
            candidate.rgb.r, candidate.rgb.g, candidate.rgb.b
          );
          if (distance < best) { best = distance; bestId = candidate.id; }
        }
        return bestId ?? nextGroups[0]?.id;
      };

      // Keep spatial memberships when the colour groups are rebuilt. Groups
      // that survive by id keep their features/regions; orphans are re-homed
      // to the nearest new colour group so shapes never vanish from the bar.
      const enriched = nextGroups.map((group) => {
        const old = prev.colorGroups.find((candidate) => candidate.id === group.id);
        return {
          ...group,
          featureIds: [...(old?.featureIds ?? [])],
          regionIds: [...(old?.regionIds ?? [])],
        };
      });
      const surviving = new Set(enriched.map((group) => group.id));
      const ownerByFeatureId = new Map<string, string>();
      for (const group of prev.colorGroups) {
        for (const featureId of group.featureIds ?? []) ownerByFeatureId.set(featureId, group.id);
      }

      const featureIdsByGroup = new Map<string, string[]>();
      for (const feature of features) {
        // Membership is authoritative; feature.groupId may be stale after a
        // manual move, which used to duplicate the chip in two groups.
        const owner = ownerByFeatureId.get(feature.id) ?? feature.groupId;
        const finalOwner = owner && surviving.has(owner) ? owner : nearestGroup(feature.meanHex);
        if (!finalOwner || !surviving.has(finalOwner)) continue;
        const ids = featureIdsByGroup.get(finalOwner) ?? [];
        ids.push(feature.id);
        featureIdsByGroup.set(finalOwner, ids);
      }
      for (const group of enriched) {
        group.featureIds = featureIdsByGroup.get(group.id) ?? [];
      }

      const relocated = new Map<string, string>();
      for (const region of regions) {
        if (surviving.has(region.colorGroupId)) continue;
        const target = nearestGroup(region.memberHex);
        if (target) relocated.set(region.id, target);
      }
      // Rebuild ownership from the real region list; this also prunes stale
      // ids left by earlier moves/merges.
      const regionIdsByGroup = new Map<string, string[]>();
      for (const region of prev.regions) {
        const groupId = relocated.get(region.id) ?? region.colorGroupId;
        if (!surviving.has(groupId)) continue;
        const ids = regionIdsByGroup.get(groupId) ?? [];
        ids.push(region.id);
        regionIdsByGroup.set(groupId, ids);
      }
      for (const group of enriched) {
        group.regionIds = regionIdsByGroup.get(group.id) ?? [];
      }

      const previousIds = new Set(prev.colorGroups.map((group) => group.id));
      const validIds = new Set([...enriched.map((group) => group.id), ...prev.manualLayerIds]);
      const nextSelected = { ...prev.selectedInGroup };
      const nextEnabled = new Set(prev.enabledGroups);
      const nextOverrides = { ...prev.colorOverrides };
      const nextTints = { ...prev.tintOverrides };

      for (const group of enriched) {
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
        colorGroups: enriched,
        regions: prev.regions.map((region) =>
          relocated.has(region.id)
            ? { ...region, colorGroupId: relocated.get(region.id)! }
            : region
        ),
        selectedInGroup: nextSelected,
        enabledGroups: nextEnabled,
        colorOverrides: nextOverrides,
        tintOverrides: nextTints,
        supergroups: nextSupergroups,
      };
    });
  }, [fullColorList, totalSamples, features, regions, commitGroupState]);

  return { distance, distanceRef, change, setImmediately };
}
