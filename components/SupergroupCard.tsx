import React from 'react';
import type { DraggedItem, Supergroup } from '../types';

interface SupergroupCardProps {
  supergroup: Supergroup;
  tintPreviewHex: string | null;
  onOpenTint: () => void;
  draggedItem: DraggedItem | null;
  onAddGroup: (supergroupId: string, groupId: string) => void;
  onClearDrag: () => void;
  children: React.ReactNode;
}

export const SupergroupCard: React.FC<SupergroupCardProps> = ({
  supergroup,
  tintPreviewHex,
  onOpenTint,
  draggedItem,
  onAddGroup,
  onClearDrag,
  children,
}) => {
  const canAcceptDrop = draggedItem?.type === 'group'
    && !supergroup.memberGroupIds.includes(draggedItem.groupId);

  return (
    <div className="border rounded-xl p-1 bg-slate-50/50 mb-1 border-slate-200">
      <div className="flex items-center gap-control mb-1 px-1">
        <div className="flex-1 text-2xs font-bold uppercase text-slate-400 tracking-widest">
          {supergroup.label || 'Supergroup'}
        </div>
        <button
          onClick={onOpenTint}
          className={`w-6 h-6 rounded-lg border shrink-0 transition-all flex items-center justify-center active:scale-[0.98] shadow-sm ${tintPreviewHex ? 'border-ink/20' : 'bg-slate-100 border-slate-200'}`}
          style={{ backgroundColor: tintPreviewHex || 'transparent' }}
          title={tintPreviewHex ? `Supergroup Tint: ${supergroup.tint?.hue}°` : 'Set Supergroup Tint'}
          aria-label={tintPreviewHex ? 'Edit supergroup tint' : 'Set supergroup tint'}
        >
          <i className={`fa-solid fa-droplet text-3xs ${tintPreviewHex ? 'text-white drop-shadow-md' : 'text-slate-300'}`}></i>
        </button>
      </div>
      <div className="px-1 flex flex-col gap-tight">
        {children}
        <div
          className={`
            h-8 rounded-lg border-2 border-dashed border-indigo-200 bg-indigo-50/50
            flex items-center justify-center gap-control text-indigo-400 font-bold text-2xs uppercase tracking-wide
            transition-all
            ${canAcceptDrop ? 'opacity-100' : 'opacity-0 h-0 overflow-hidden py-0 border-0'}
          `}
          onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (draggedItem?.type === 'group') {
              onAddGroup(supergroup.id, draggedItem.groupId);
              onClearDrag();
            }
          }}
        >
          <i className="fa-solid fa-plus"></i> Add Group
        </div>
      </div>
    </div>
  );
};
