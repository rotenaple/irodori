import React, { useEffect, useRef, useState } from 'react';
import type { ColorGroup, DraggedItem, RecolorMode, Supergroup, TintSettings } from '../../types';
import { applyTintToHex } from '../../utils/colorUtils';
import {
  addGroupToSupergroup,
  createSupergroup as createSupergroupOp,
  removeGroupFromSupergroups,
} from '../../utils/supergroupOperations';
import { ColorGroupCard, type GroupCardItem } from '../ColorGroupCard';
import { SupergroupCard } from '../SupergroupCard';
import { SectionHeader, SliderControl } from './ControlPanelUi';

interface ColorMappingSectionProps {
  image: string | null;
  colorGroups: ColorGroup[];
  manualLayerIds: string[];
  selectedInGroup: Record<string, string>;
  enabledGroups: Set<string>;
  setEnabledGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  colorOverrides: Record<string, string>;
  tintOverrides: Record<string, TintSettings>;
  supergroups: Supergroup[];
  setSupergroups: React.Dispatch<React.SetStateAction<Supergroup[]>>;
  colorGroupingDistance: number;
  setColorGroupingDistance: (value: number) => void;
  disableRecoloring: boolean;
  setDisableRecoloring: (value: boolean) => void;
  preserveShading: boolean;
  setPreserveShading: (value: boolean) => void;
  recolorMode: RecolorMode;
  setRecolorMode: (value: RecolorMode) => void;
  onRecomputeGroups: () => void;
  onAddManualLayer: () => void;
  onRemoveManualLayer: (id: string) => void;
  onEditTarget: (id: string, type: 'original' | 'recolor') => void;
  onMoveColor: (colorHex: string, sourceGroupId: string, targetGroupId: string | 'new') => void;
  onMergeGroups: (sourceGroupId: string, targetGroupId: string) => void;
  setHoveredColor: (hex: string | null) => void;
  hoveredGroupId: string | null;
  setHoveredGroupId: (id: string | null) => void;
  draggedItem: DraggedItem | null;
  setDraggedItem: (item: DraggedItem | null) => void;
  totalSamples: number;
  mobileViewTarget: { id: string; type: 'group' | 'color' } | null;
  onMobileViewToggle: (id: string, type: 'group' | 'color') => void;
  setTintModalGroupId: (id: string | null) => void;
  activeTab: 'original' | 'processed';
  activeInfos: Set<string>;
  toggleInfo: (key: string) => void;
  subcolorLimit: number;
}

export const ColorMappingSection: React.FC<ColorMappingSectionProps> = ({
  image,
  colorGroups,
  manualLayerIds,
  selectedInGroup,
  enabledGroups,
  setEnabledGroups,
  colorOverrides,
  tintOverrides,
  supergroups,
  setSupergroups,
  colorGroupingDistance,
  setColorGroupingDistance,
  disableRecoloring,
  setDisableRecoloring,
  preserveShading,
  setPreserveShading,
  recolorMode,
  setRecolorMode,
  onRecomputeGroups,
  onAddManualLayer,
  onRemoveManualLayer,
  onEditTarget,
  onMoveColor,
  onMergeGroups,
  setHoveredColor,
  hoveredGroupId,
  setHoveredGroupId,
  draggedItem,
  setDraggedItem,
  totalSamples,
  mobileViewTarget,
  onMobileViewToggle,
  setTintModalGroupId,
  activeTab,
  activeInfos,
  toggleInfo,
  subcolorLimit,
}) => {
  const [activeGroupPopup, setActiveGroupPopup] = useState<string | null>(null);
  const [activeSubcolorPopup, setActiveSubcolorPopup] = useState<{ groupId: string; colorHex: string } | null>(null);
  const supergroupIdRef = useRef(0);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as HTMLElement;
      if (activeGroupPopup && !target.closest('.group-popup-menu') && !target.closest('.group-action-btn')) {
        setActiveGroupPopup(null);
      }
      if (activeSubcolorPopup && !target.closest('.subcolor-popup-menu') && !target.closest('.subcolor-item')) {
        setActiveSubcolorPopup(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [activeGroupPopup, activeSubcolorPopup]);

  const createSupergroup = (groupIds: string[]) => {
    if (groupIds.length < 2) return;
    const id = `super-${supergroupIdRef.current++}`;
    setSupergroups((prev) => createSupergroupOp(prev, id, `Group ${prev.length + 1}`, groupIds));
  };

  const ungroupFromSupergroup = (groupId: string) => {
    setSupergroups((prev) => removeGroupFromSupergroups(prev, groupId));
  };

  const toggleGroupSelection = (id: string) => {
    setEnabledGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addToSupergroup = (supergroupId: string, groupId: string) => {
    setSupergroups((prev) => addGroupToSupergroup(prev, supergroupId, groupId));
  };

  const renderGroupItem = (group: GroupCardItem, isSupergroupMember = false) => (
    <ColorGroupCard
      key={group.id}
      group={group}
      isSupergroupMember={isSupergroupMember}
      enabledGroups={enabledGroups}
      hoveredGroupId={hoveredGroupId}
      setHoveredGroupId={setHoveredGroupId}
      selectedInGroup={selectedInGroup}
      colorOverrides={colorOverrides}
      tintOverrides={tintOverrides}
      colorGroups={colorGroups}
      supergroups={supergroups}
      totalSamples={totalSamples}
      subcolorLimit={subcolorLimit}
      activeTab={activeTab}
      mobileViewTarget={mobileViewTarget}
      draggedItem={draggedItem}
      setDraggedItem={setDraggedItem}
      setHoveredColor={setHoveredColor}
      activeGroupPopup={activeGroupPopup}
      setActiveGroupPopup={setActiveGroupPopup}
      activeSubcolorPopup={activeSubcolorPopup}
      setActiveSubcolorPopup={setActiveSubcolorPopup}
      recolorMode={recolorMode}
      actions={{
        onEditTarget,
        onMergeGroups,
        onMoveColor,
        onRemoveManualLayer,
        onMobileViewToggle,
        onOpenTint: (id) => setTintModalGroupId(id),
        onToggleEnabled: toggleGroupSelection,
        onCreateSupergroup: createSupergroup,
        onAddToSupergroup: addToSupergroup,
        onUngroup: ungroupFromSupergroup,
      }}
    />
  );

  return (
    <>
      <div className="px-0.5">
        <SectionHeader
          title="Color Mapping"
          isEnabled={!disableRecoloring}
          onToggleEnabled={() => setDisableRecoloring(!disableRecoloring)}
          disabledStyle={disableRecoloring}
          rightElement={
            <div className="flex items-center gap-tight">
              <button
                onClick={onRecomputeGroups}
                disabled={disableRecoloring || colorGroups.length === 0}
                className={`text-3xs font-bold uppercase px-1.5 py-0.5 bg-white border border-ink/10 rounded-lg hover:bg-slate-50 transition-colors shadow-sm text-accent ${disableRecoloring ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <i className="fa-solid fa-arrows-rotate mr-1"></i> Recompute
              </button>
              <button
                onClick={onAddManualLayer}
                disabled={disableRecoloring}
                className={`text-3xs font-bold uppercase px-1.5 py-0.5 bg-white border border-ink/10 rounded-lg hover:bg-slate-50 transition-colors shadow-sm text-accent ${disableRecoloring ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <i className="fa-solid fa-plus mr-1"></i> Add
              </button>
            </div>
          }
        />

        <div className={`flex items-center gap-tight mb-2 transition-opacity ${disableRecoloring ? 'opacity-40 pointer-events-none' : ''}`}>
          <span className="text-2xs font-bold uppercase tracking-wide text-ink shrink-0">Method</span>
          <div
            role="group"
            aria-label="Recolour method"
            className="flex flex-1 bg-slate-100 rounded-lg p-0.5"
          >
            {(['palette', 'tint'] as const).map((method) => (
              <button
                key={method}
                type="button"
                aria-pressed={recolorMode === method}
                data-testid={`recolor-mode-${method}`}
                onClick={() => setRecolorMode(method)}
                className={`flex-1 px-1.5 py-1 text-3xs font-bold uppercase rounded-md transition-colors ${
                  recolorMode === method
                    ? 'bg-white text-ink shadow-sm'
                    : 'text-slate-500 hover:text-ink'
                }`}
              >
                {method === 'palette' ? 'Palette' : 'Tint'}
              </button>
            ))}
          </div>
        </div>
        <p className="text-2xs text-slate-500 leading-tight mb-2">
          {recolorMode === 'palette'
            ? 'Every group uses its chosen target colour.'
            : 'Every group uses a hue/saturation/lightness transform. Untinted groups stay unchanged.'}
        </p>

        <div className={`transition-opacity ${disableRecoloring ? 'opacity-40 pointer-events-none' : ''}`}>
          <div className="mb-2">
            <SliderControl
              label="Color Grouping"
              value={colorGroupingDistance}
              max={100}
              step={5}
              onChange={setColorGroupingDistance}
              infoKey="grouping"
              description="Controls how similar colors must be to group together. Lower values create more groups with tighter color ranges; higher values merge similar colors into fewer groups."
              isInfoOpen={activeInfos.has('grouping')}
              onInfoToggle={() => toggleInfo('grouping')}
              unit=""
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-2xs font-bold uppercase tracking-wide text-ink">Preserve Shading</span>
              <button
                onClick={() => toggleInfo('preserveshading')}
                aria-label="About Preserve Shading"
                className={`text-accent transition-colors ${activeInfos.has('preserveshading') ? '' : 'opacity-70'}`}
              >
                <i className="fa-solid fa-circle-info"></i>
              </button>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preserveShading}
              data-testid="preserve-shading"
              onClick={() => setPreserveShading(!preserveShading)}
              className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${preserveShading ? 'bg-accent' : 'bg-slate-300'}`}
            >
              <span className={`block w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${preserveShading ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
          </div>
          {activeInfos.has('preserveshading') && (
            <p className="text-2xs text-slate-500 leading-tight mt-1">
              Keeps the folds and wave shadows inside a group. Each shade is remapped from the group’s
              representative colour to the chosen target instead of being flattened to one flat colour.
            </p>
          )}
          <p className="text-2xs text-slate-500 leading-tight mt-2">
            Drag groups or colours to merge and move them. On touch, use the group and colour action menus instead.
          </p>
        </div>
      </div>

      <div
        className={`flex flex-col gap-tight pr-1 transition-opacity duration-300 ${disableRecoloring ? 'opacity-40 pointer-events-none grayscale' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (draggedItem?.type === 'group') {
            ungroupFromSupergroup(draggedItem.groupId);
            setDraggedItem(null);
          }
        }}
      >
        {!image && (
          <p className="text-2xs italic text-slate-400 text-center py-4 uppercase tracking-widest border border-dashed border-slate-200 rounded-xl">
            Import to extract colors
          </p>
        )}
        {supergroups.map((supergroup) => {
          const tintPreviewHex = supergroup.tint ? (() => {
            const firstGroup = supergroup.memberGroupIds
              .map((gid) => colorGroups.find((group) => group.id === gid))
              .find((group): group is ColorGroup => Boolean(group));
            if (!firstGroup) return null;
            const sourceHex = selectedInGroup[firstGroup.id]
              || firstGroup.representativeHex
              || firstGroup.members[0]?.hex
              || '#000000';
            return applyTintToHex(sourceHex, firstGroup.baseHue ?? 0, supergroup.tint);
          })() : null;

          return (
            <SupergroupCard
              key={supergroup.id}
              supergroup={supergroup}
              tintPreviewHex={tintPreviewHex}
              onOpenTint={() => setTintModalGroupId(supergroup.id)}
              draggedItem={draggedItem}
              onAddGroup={addToSupergroup}
              onClearDrag={() => setDraggedItem(null)}
            >
              {supergroup.memberGroupIds.map((gid) => {
                const group = colorGroups.find((candidate) => candidate.id === gid);
                return group ? renderGroupItem(group, true) : null;
              })}
            </SupergroupCard>
          );
        })}

        {([
          ...colorGroups,
          ...manualLayerIds.map((id) => ({ id, isManual: true as const })),
        ] as GroupCardItem[])
          .filter((item) => !supergroups.some((supergroup) => supergroup.memberGroupIds.includes(item.id)))
          .map((item) => renderGroupItem(item))}

        {draggedItem?.type === 'color' && (
          <div
            className="p-3 rounded-xl border-2 border-dashed border-accent bg-accent/5 flex items-center justify-center gap-control text-accent font-bold text-2xs uppercase tracking-wide transition-all hover:bg-accent/10"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
            onDrop={(event) => {
              event.preventDefault();
              if (draggedItem.type === 'color' && draggedItem.colorHex) {
                onMoveColor(draggedItem.colorHex, draggedItem.groupId, 'new');
              }
              setDraggedItem(null);
            }}
          >
            <i className="fa-solid fa-plus-circle"></i><span>Drop here to create new group</span>
          </div>
        )}
      </div>
    </>
  );
};
