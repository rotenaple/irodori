import React, { useState } from 'react';
import type { ColorGroup, DraggedItem, ImageFeature, RecolorMode, Supergroup, TintSettings } from '../types';
import { applyTintToHex, groupHasCoherentHue } from '../utils/colorUtils';

export type GroupCardItem = ColorGroup | { id: string; isManual: true };

export interface ColorGroupCardActions {
  onEditTarget: (id: string, type: 'original' | 'recolor') => void;
  onMergeGroups: (sourceGroupId: string, targetGroupId: string) => void;
  onMoveColor: (colorHex: string, sourceGroupId: string, targetGroupId: string | 'new') => void;
  onMoveFeature: (feature: ImageFeature, sourceGroupId: string, targetGroupId: string | 'new') => void;
  onSelectFeature: (features: ImageFeature[]) => void;
  onHoverFeature: (featureId: string | null) => void;
  onRemoveManualLayer: (id: string) => void;
  onMobileViewToggle: (id: string, type: 'group' | 'color') => void;
  onOpenTint: (id: string) => void;
  onToggleEnabled: (id: string) => void;
  onCreateSupergroup: (groupIds: string[]) => void;
  onAddToSupergroup: (supergroupId: string, groupId: string) => void;
  onUngroup: (groupId: string) => void;
}

export interface ColorGroupCardProps {
  group: GroupCardItem;
  isSupergroupMember: boolean;
  enabledGroups: Set<string>;
  hoveredGroupId: string | null;
  setHoveredGroupId: (id: string | null) => void;
  selectedInGroup: Record<string, string>;
  colorOverrides: Record<string, string>;
  tintOverrides: Record<string, TintSettings>;
  colorGroups: ColorGroup[];
  features: ImageFeature[];
  image: string | null;
  shapeStats?: { count: number; pixels: number };
  deletable?: boolean;
  supergroups: Supergroup[];
  totalSamples: number;
  subcolorLimit: number;
  activeTab: 'original' | 'processed';
  mobileViewTarget: { id: string; type: 'group' | 'color' } | null;
  draggedItem: DraggedItem | null;
  setDraggedItem: (item: DraggedItem | null) => void;
  setHoveredColor: (hex: string | null) => void;
  activeGroupPopup: string | null;
  setActiveGroupPopup: (id: string | null) => void;
  activeSubcolorPopup: { groupId: string; colorHex: string } | null;
  setActiveSubcolorPopup: (value: { groupId: string; colorHex: string } | null) => void;
  recolorMode: RecolorMode;
  actions: ColorGroupCardActions;
}

export const ColorGroupCard: React.FC<ColorGroupCardProps> = ({
  group,
  isSupergroupMember,
  enabledGroups,
  hoveredGroupId,
  setHoveredGroupId,
  selectedInGroup,
  colorOverrides,
  tintOverrides,
  colorGroups,
  features,
  image,
  shapeStats,
  deletable = false,
  supergroups,
  totalSamples,
  subcolorLimit,
  activeTab,
  mobileViewTarget,
  draggedItem,
  setDraggedItem,
  setHoveredColor,
  activeGroupPopup,
  setActiveGroupPopup,
  activeSubcolorPopup,
  setActiveSubcolorPopup,
  recolorMode,
  actions,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [activeFeatureMenu, setActiveFeatureMenu] = useState<string | null>(null);
  const [showAllParts, setShowAllParts] = useState(false);

  const isManual = 'isManual' in group && group.isManual === true;
  const colorGroup = isManual ? null : (group as ColorGroup);
  const isSelected = enabledGroups.has(group.id);
  const isHovered = hoveredGroupId === group.id;
  const sourceColor = isManual
    ? (selectedInGroup[group.id] || '#ffffff')
    : (selectedInGroup[group.id] || colorGroup?.representativeHex || '#000000');
  const overrideColor = colorOverrides[group.id];
  const groupTint = tintOverrides[group.id]
    ?? supergroups.find((supergroup) => supergroup.tint && supergroup.memberGroupIds.includes(group.id))?.tint;
  const tintedColor = groupTint && !isManual
    ? applyTintToHex(sourceColor, colorGroup?.baseHue ?? 0, {
        ...groupTint,
        representativeHex: colorGroup?.representativeHex ?? sourceColor,
        groupHasHue: colorGroup ? groupHasCoherentHue(colorGroup.members) : false,
      })
    : undefined;
  const displayTarget = overrideColor || tintedColor;
  // One editor button serves both modes: it opens the colour picker in Palette
  // mode and the tint dialog in Tint mode.
  const editorColor = recolorMode === 'tint' ? (tintedColor ?? sourceColor) : displayTarget;
  const isBeingDragged = draggedItem?.type === 'group' && draggedItem.groupId === group.id;
  const otherGroups = colorGroups.filter((candidate) => candidate.id !== group.id);
  const availableNewSupergroupGroups = otherGroups.filter(
    (candidate) => !supergroups.some((supergroup) => supergroup.memberGroupIds.includes(candidate.id))
  );

  return (
    <div
      className={`
        group relative flex flex-col gap-tight p-2 rounded-lg border transition-all duration-200
        ${isSelected
          ? 'bg-blue-50/50 border-blue-200 shadow-sm'
          : isHovered
            ? 'bg-white border-gray-300 shadow-sm'
            : 'bg-gray-50/50 border-gray-200 hover:border-gray-300'
        }
        ${isSupergroupMember ? 'ml-0' : ''}
        ${isBeingDragged ? 'opacity-50' : ''}
        ${dragOver && (draggedItem?.type === 'color' || draggedItem?.type === 'feature') ? 'ring-2 ring-blue-400' : ''}
      `}
      data-testid="color-group"
      onMouseEnter={() => setHoveredGroupId(group.id)}
      onMouseLeave={(event) => {
        // Moving between a card and its parts should not clear the preview.
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setHoveredGroupId(null);
      }}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', group.id);
        event.dataTransfer.effectAllowed = 'move';
        setDraggedItem({ type: 'group', groupId: group.id });
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (draggedItem && draggedItem.groupId !== group.id) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        if (draggedItem?.type === 'color' && draggedItem.colorHex && draggedItem.groupId !== group.id) {
          actions.onMoveColor(draggedItem.colorHex, draggedItem.groupId, group.id);
          setDraggedItem(null);
        } else if (draggedItem?.type === 'feature' && draggedItem.featureId && draggedItem.groupId !== group.id) {
          const feature = features.find((candidate) => candidate.id === draggedItem.featureId);
          if (feature) actions.onMoveFeature(feature, draggedItem.groupId, group.id);
          setDraggedItem(null);
        }
      }}
    >
      {dragOver && draggedItem?.type === 'group' && draggedItem.groupId !== group.id && (
        <div className="absolute inset-0 z-20 flex flex-col rounded-lg overflow-hidden bg-white/90 backdrop-blur-sm border-2 border-blue-400 shadow-lg">
          <div
            className="flex-1 flex items-center justify-center gap-control bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer border-b border-blue-200"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              actions.onMergeGroups(draggedItem.groupId, group.id);
              setDraggedItem(null);
              setDragOver(false);
            }}
          >
            <i className="fa-solid fa-object-group text-blue-600"></i>
            <span className="text-2xs font-bold uppercase text-blue-700">Merge</span>
          </div>
          {!isSupergroupMember && (
            <div
              className="flex-1 flex items-center justify-center gap-control bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
              onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                actions.onCreateSupergroup([draggedItem.groupId, group.id]);
                setDraggedItem(null);
                setDragOver(false);
              }}
            >
              <i className="fa-solid fa-layer-group text-indigo-600"></i>
              <span className="text-2xs font-bold uppercase text-indigo-700">Group</span>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-control mb-1">
        <button
          onClick={(event) => {
            event.stopPropagation();
            actions.onToggleEnabled(group.id);
          }}
          aria-label={isSelected ? `Disable ${group.id}` : `Enable ${group.id}`}
          aria-pressed={isSelected}
          className={`
            w-5 h-5 rounded border flex items-center justify-center transition-colors flex-shrink-0
            ${isSelected
              ? 'bg-blue-500 border-blue-500 text-white'
              : 'bg-white border-gray-300 hover:border-blue-400 text-transparent'
            }
          `}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
          </svg>
        </button>

        <button
          onClick={() => actions.onEditTarget(group.id, 'original')}
          data-testid="source-color"
          className={`
            flex-1 h-8 rounded-md shadow-sm border border-black/5 relative overflow-hidden group/bar
            transition-transform active:scale-[0.99]
            ${isManual ? 'bg-transparent border-dashed border-gray-400' : ''}
          `}
          style={{ backgroundColor: sourceColor }}
          title="Set Canonical Color (Source)"
        >
          <div className="absolute inset-0 flex items-center justify-between px-2">
            <span className="font-mono text-2xs font-bold text-white/90 drop-shadow-md uppercase">
              {isManual ? 'Manual' : sourceColor}
            </span>
            {!isManual && totalSamples > 0 && colorGroup && (
              <span className="bg-black/20 backdrop-blur-[1px] text-white text-3xs font-medium px-1.5 py-0.5 rounded-full">
                {((colorGroup.totalCount / totalSamples) * 100).toFixed(1)}%
              </span>
            )}
          </div>
        </button>

        <i className="fa-solid fa-chevron-right text-slate-300 text-2xs"></i>

        <button
          onClick={() => {
            if (recolorMode === 'tint') actions.onOpenTint(group.id);
            else actions.onEditTarget(group.id, 'recolor');
          }}
          data-testid="target-color"
          aria-label={recolorMode === 'tint' ? `Tint ${group.id}` : `Recolour ${group.id}`}
          className={`
            w-8 h-8 rounded-md flex items-center justify-center transition-all active:scale-95 shadow-sm border border-black/5
            ${editorColor ? 'ring-2 ring-offset-1 ring-blue-400' : 'bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-slate-600'}
          `}
          style={editorColor ? { backgroundColor: editorColor } : undefined}
          title={recolorMode === 'tint' ? 'Tint this group' : (editorColor ? `Override: ${editorColor}\nClick to change` : 'Set Recolor Override')}
        >
          {!editorColor && <i className="fa-solid fa-eye-dropper text-xs"></i>}
        </button>

        <div className="touch-only-actions gap-tight">
        <div className="relative ml-1">
          <button
            data-testid="group-action-btn"
            onClick={(event) => {
              event.stopPropagation();
              setActiveGroupPopup(activeGroupPopup === group.id ? null : group.id);
            }}
            className={`
              w-8 h-8 rounded-md flex items-center justify-center transition-all active:scale-95 shadow-sm border border-black/5 group-action-btn
              ${activeGroupPopup === group.id || (mobileViewTarget?.id === group.id && mobileViewTarget?.type === 'group')
                ? 'bg-indigo-500 text-white border-indigo-600'
                : 'bg-white text-slate-400 hover:text-slate-600 hover:bg-slate-50'
              }
            `}
            title="Group Actions"
            aria-label="Group actions"
            aria-haspopup="menu"
            aria-expanded={activeGroupPopup === group.id}
          >
            <i className="fa-solid fa-ellipsis-vertical text-xs"></i>
          </button>

          {activeGroupPopup === group.id && (
            <div
              className="absolute right-0 top-full mt-1 z-50 w-48 bg-white rounded-lg shadow-xl border border-slate-200 overflow-hidden group-popup-menu flex flex-col"
              role="menu"
              aria-label="Group actions"
            >
              {activeTab === 'original' && (
                <button
                  role="menuitem"
                  onClick={(event) => {
                    event.stopPropagation();
                    actions.onMobileViewToggle(group.id, 'group');
                    setActiveGroupPopup(null);
                  }}
                  className={`w-full text-left px-3 py-3 text-xs flex items-center gap-control border-b border-slate-100 hover:bg-slate-50 ${mobileViewTarget?.id === group.id && mobileViewTarget?.type === 'group' ? 'text-blue-600 font-bold bg-blue-50' : 'text-slate-600'}`}
                >
                  <i className={`fa-solid ${mobileViewTarget?.id === group.id && mobileViewTarget?.type === 'group' ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                  <span>{mobileViewTarget?.id === group.id && mobileViewTarget?.type === 'group' ? 'Stop Viewing' : 'Highlight this Group'}</span>
                </button>
              )}

              <div className="bg-slate-50 px-3 py-2 border-b border-slate-100 text-2xs font-bold uppercase text-slate-500 tracking-wider">
                Merge With...
              </div>
              <div>
                {otherGroups.map((candidate) => (
                  <button
                    key={candidate.id}
                    role="menuitem"
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.onMergeGroups(group.id, candidate.id);
                      setActiveGroupPopup(null);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-blue-50 hover:text-blue-600 flex items-center gap-control border-b border-slate-50 last:border-0"
                  >
                    <span className="w-3 h-3 rounded-full border border-black/10" style={{ backgroundColor: candidate.representativeHex }}></span>
                    <span>{candidate.representativeHex}</span>
                  </button>
                ))}
                {otherGroups.length === 0 && (
                  <div className="px-3 py-2 text-2xs italic text-slate-400">No other groups</div>
                )}
              </div>

              <div className="bg-slate-50 px-3 py-2 border-y border-slate-100 text-2xs font-bold uppercase text-slate-500 tracking-wider">
                Add to Supergroup...
              </div>
              <div>
                {supergroups.map((supergroup) => {
                  const members = supergroup.memberGroupIds
                    .map((id) => colorGroups.find((candidate) => candidate.id === id))
                    .filter((candidate): candidate is ColorGroup => Boolean(candidate));
                  return (
                    <button
                      key={supergroup.id}
                      role="menuitem"
                      onClick={(event) => {
                        event.stopPropagation();
                        actions.onAddToSupergroup(supergroup.id, group.id);
                        setActiveGroupPopup(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-control border-b border-slate-50 last:border-0"
                    >
                      <i className="fa-solid fa-layer-group text-2xs shrink-0"></i>
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {members.map((member) => (
                          <div key={member.id} className="w-3 h-3 rounded-full border border-white shadow-sm relative z-0" style={{ backgroundColor: member.representativeHex }} />
                        ))}
                      </div>
                      <div className="text-3xs text-slate-400 font-mono truncate min-w-0 flex-1">
                        {members.map((member) => member.representativeHex).join(', ')}
                      </div>
                    </button>
                  );
                })}

                {availableNewSupergroupGroups.map((candidate) => (
                  <button
                    key={`new-sg-${candidate.id}`}
                    role="menuitem"
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.onCreateSupergroup([group.id, candidate.id]);
                      setActiveGroupPopup(null);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-control border-b border-slate-50 last:border-0"
                  >
                    <i className="fa-solid fa-plus text-2xs"></i>
                    <span className="w-3 h-3 rounded-full border border-black/10" style={{ backgroundColor: candidate.representativeHex }}></span>
                    <span>New w/ {candidate.representativeHex}</span>
                  </button>
                ))}

                {supergroups.length === 0 && availableNewSupergroupGroups.length === 0 && (
                  <div className="px-3 py-2 text-2xs italic text-slate-400">No options available</div>
                )}
              </div>
            </div>
          )}
        </div>
        </div>

        <div className="flex items-center gap-tight ml-1">
          {isSupergroupMember && (
            <button
              onClick={() => actions.onUngroup(group.id)}
              className="w-8 h-8 rounded-md flex items-center justify-center transition-all active:scale-95 shadow-sm border border-black/5 bg-white text-slate-400 hover:text-slate-600 hover:bg-slate-50"
              title="Remove from Supergroup"
              aria-label="Remove from supergroup"
            >
              <i className="fa-solid fa-arrow-right-from-bracket text-xs"></i>
            </button>
          )}
          {(isManual || deletable) && (
            <button
              onClick={() => actions.onRemoveManualLayer(group.id)}
              data-testid="delete-group"
              className="w-8 h-8 rounded-md flex items-center justify-center transition-all active:scale-95 shadow-sm border border-black/5 bg-white text-slate-400 hover:text-red-600 hover:bg-red-50"
              title="Delete group"
              aria-label="Delete group"
            >
              <i className="fa-solid fa-trash text-xs"></i>
            </button>
          )}
        </div>
      </div>

      {shapeStats && shapeStats.count > 0 && (
        <div data-testid="group-shapes" className="pl-7 pb-1 text-2xs text-slate-500 font-medium">
          <i className="fa-solid fa-shapes mr-1 text-accent"></i>
          {shapeStats.count} {shapeStats.count === 1 ? 'shape' : 'shapes'} · {shapeStats.pixels.toLocaleString()} px
        </div>
      )}

      {'featureIds' in group && group.featureIds && group.featureIds.length > 0 && (
        <div className="pl-7 pb-1" data-testid="group-features">
          <div className="text-2xs text-slate-400 mb-1">Detected parts — drag to another group</div>
          <div className="flex flex-wrap gap-1">
            {(showAllParts ? group.featureIds : group.featureIds.slice(0, 6)).map((featureId) => {
              const feature = features.find((candidate) => candidate.id === featureId);
              if (!feature) return null;
              return (
                <div key={featureId} className="relative">
                  <button
                    data-testid="group-feature-chip"
                    data-feature-id={feature.id}
                    data-mean-hex={feature.meanHex}
                    data-pixel-count={feature.pixelCount}
                    draggable
                    onDragStart={(event) => {
                      event.stopPropagation();
                      setDraggedItem({ type: 'feature', featureId, groupId: group.id });
                    }}
                    onMouseEnter={() => actions.onHoverFeature(featureId)}
                    onMouseLeave={() => actions.onHoverFeature(null)}
                    onClick={() => setActiveFeatureMenu(activeFeatureMenu === featureId ? null : featureId)}
                    title={`${featureId} · ${feature.pixelCount} px`}
                    className="flex items-center gap-1 px-1.5 py-1 rounded border border-slate-200 bg-white hover:border-blue-400 text-2xs text-slate-600"
                  >
                    <FeatureChipThumb feature={feature} image={image} />
                    {feature.pixelCount > 999 ? `${(feature.pixelCount / 1000).toFixed(1)}k` : feature.pixelCount}
                  </button>
                  {activeFeatureMenu === featureId && (
                    <div className="absolute left-0 top-full z-50 mt-1 w-36 bg-white border border-slate-200 rounded-lg shadow-xl p-1">
                      {colorGroups.filter((candidate) => candidate.id !== group.id).map((candidate) => (
                        <button
                          key={candidate.id}
                          onClick={() => {
                            actions.onMoveFeature(feature, group.id, candidate.id);
                            setActiveFeatureMenu(null);
                          }}
                          className="w-full text-left px-2 py-1 rounded text-2xs hover:bg-slate-100 truncate"
                        >
                          {candidate.id}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          actions.onSelectFeature([feature]);
                          setActiveFeatureMenu(null);
                        }}
                        className="w-full text-left px-2 py-1 rounded text-2xs text-sky-700 font-bold hover:bg-slate-100"
                      >
                        Select on image
                      </button>
                      <button
                        onClick={() => {
                          actions.onMoveFeature(feature, group.id, 'new');
                          setActiveFeatureMenu(null);
                        }}
                        className="w-full text-left px-2 py-1 rounded text-2xs text-accent font-bold hover:bg-slate-100"
                      >
                        + New group
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {group.featureIds.length > 6 && (
            <button
              data-testid="group-parts-toggle"
              onClick={() => setShowAllParts((value) => !value)}
              className="mt-1 text-2xs font-bold uppercase tracking-widest text-slate-500 hover:text-ink"
            >
              {showAllParts ? 'Show fewer parts' : `Show ${group.featureIds.length - 6} more parts`}
            </button>
          )}
        </div>
      )}

      {!isManual && colorGroup && colorGroup.members.length > 0 && (
        <div className="pl-7">
          <div className="flex flex-wrap gap-0.5">
            {colorGroup.members.slice(0, expanded ? undefined : subcolorLimit).map((member) => (
              <div key={member.hex} className="relative subcolor-item">
                <button
                  type="button"
                  className="w-3 h-3 rounded-full border border-black/5 shadow-sm cursor-grab active:cursor-grabbing hover:scale-125 transition-transform"
                  style={{ backgroundColor: member.hex }}
                  title={`${member.hex} (${member.count} pixels)\nDrag to ungroup`}
                  aria-label={`Color ${member.hex} actions`}
                  aria-haspopup="menu"
                  aria-expanded={activeSubcolorPopup?.groupId === group.id && activeSubcolorPopup?.colorHex === member.hex}
                  draggable
                  onMouseEnter={() => setHoveredColor(member.hex)}
                  onMouseLeave={() => setHoveredColor(null)}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text/plain', member.hex);
                    event.dataTransfer.effectAllowed = 'move';
                    setDraggedItem({ type: 'color', colorHex: member.hex, groupId: group.id });
                    event.stopPropagation();
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    setActiveSubcolorPopup(
                      activeSubcolorPopup?.groupId === group.id && activeSubcolorPopup?.colorHex === member.hex
                        ? null
                        : { groupId: group.id, colorHex: member.hex }
                    );
                  }}
                />
                {activeSubcolorPopup?.groupId === group.id && activeSubcolorPopup?.colorHex === member.hex && (
                  <div
                    className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-50 bg-white rounded-lg shadow-xl border border-slate-200 subcolor-popup-menu flex flex-col w-36 max-h-64 overflow-y-auto"
                    role="menu"
                    aria-label={`Actions for ${member.hex}`}
                  >
                    {activeTab === 'original' && (
                      <button
                        role="menuitem"
                        onClick={(event) => {
                          event.stopPropagation();
                          actions.onMobileViewToggle(member.hex, 'color');
                          setActiveSubcolorPopup(null);
                        }}
                        className={`w-full text-left px-3 py-2 text-xs flex items-center gap-control border-b border-slate-100 hover:bg-slate-50 ${mobileViewTarget?.id === member.hex ? 'text-blue-600 font-bold bg-blue-50' : 'text-slate-600'}`}
                      >
                        <i className="fa-solid fa-eye"></i> Highlight
                      </button>
                    )}
                    <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-100 text-3xs font-bold uppercase text-slate-500 tracking-wider">
                      Move to...
                    </div>
                    {otherGroups.map((target) => (
                      <button
                        key={`move-${target.id}`}
                        role="menuitem"
                        onClick={(event) => {
                          event.stopPropagation();
                          actions.onMoveColor(member.hex, group.id, target.id);
                          setActiveSubcolorPopup(null);
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-blue-50 hover:text-blue-600 flex items-center gap-control border-b border-slate-50 last:border-0"
                      >
                        <span className="w-3 h-3 rounded-full border border-black/10" style={{ backgroundColor: target.representativeHex }}></span>
                        <span>{target.representativeHex}</span>
                      </button>
                    ))}
                    {otherGroups.length === 0 && (
                      <div className="px-3 py-2 text-2xs italic text-slate-400">No other groups</div>
                    )}
                    <button
                      role="menuitem"
                      onClick={(event) => {
                        event.stopPropagation();
                        actions.onMoveColor(member.hex, group.id, 'new');
                        setActiveSubcolorPopup(null);
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 flex items-center gap-control border-t border-slate-100"
                    >
                      <i className="fa-solid fa-plus-circle"></i> New Group
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {colorGroup.members.length > subcolorLimit && (
            <button
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((value) => !value);
              }}
              className="text-3xs font-bold text-slate-400 hover:text-slate-600 mt-1 flex items-center gap-tight"
            >
              {expanded ? (
                <><i className="fa-solid fa-chevron-up"></i> Show Less</>
              ) : (
                <><i className="fa-solid fa-chevron-down"></i> See All ({Math.max(0, colorGroup.members.length - subcolorLimit)} more)</>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Tiny cropped preview of a detected part. Every thumbnail shares one decoded,
 * downscaled source image, so 45 chips do not each decode a full-size image.
 */
const thumbSourceCache = new Map<string, HTMLCanvasElement>();
function getThumbSource(image: string): HTMLCanvasElement | null {
  const cached = thumbSourceCache.get(image);
  if (cached) return cached;
  if (thumbSourceCache.size > 4) thumbSourceCache.clear();
  const canvas = document.createElement('canvas');
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 256 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = image;
  thumbSourceCache.set(image, canvas);
  return canvas;
}

const FeatureChipThumb: React.FC<{ feature: ImageFeature; image: string | null }> = React.memo(({ feature, image }) => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    if (!image) return;
    let frame = 0;
    const draw = () => {
      const source = getThumbSource(image);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!source || !source.width || !canvas || !ctx) {
        if (frame < 120) frame = requestAnimationFrame(draw);
        return;
      }
      const size = 18;
      canvas.width = size;
      canvas.height = size;
      const bw = Math.max(1, feature.bbox.x1 - feature.bbox.x0 + 1);
      const bh = Math.max(1, feature.bbox.y1 - feature.bbox.y0 + 1);
      const scale = Math.min(size / bw, size / bh);
      const ox = (size - bw * scale) / 2;
      const oy = (size - bh * scale) / 2;
      const sx = feature.bbox.x0 * (source.width / (feature.sourceWidth || source.width));
      const sy = feature.bbox.y0 * (source.height / (feature.sourceHeight || source.height));
      const sw = bw * (source.width / (feature.sourceWidth || source.width));
      const sh = bh * (source.height / (feature.sourceHeight || source.height));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, sx, sy, sw, sh, ox, oy, bw * scale, bh * scale);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.5)';
      let drawn = 0;
      for (const span of feature.spans) {
        if (drawn++ > 5000) break;
        ctx.fillRect(
          ox + (span.x0 - feature.bbox.x0) * scale,
          oy + (span.y - feature.bbox.y0) * scale,
          Math.max(1, (span.x1 - span.x0 + 1) * scale),
          Math.max(1, scale)
        );
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [feature, image]);
  return <canvas ref={canvasRef} className="w-[18px] h-[18px] rounded-sm border border-black/10" />;
});
