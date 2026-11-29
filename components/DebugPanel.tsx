import React, { useRef } from 'react';
import type { RecolorMode } from '../types';

interface DebugPanelProps {
  fileName: string;
  dimensions: { width: number; height: number } | null;
  groupCount: number;
  regionCount: number;
  featureCount: number;
  recolorMode: RecolorMode;
  groupingDistance: number;
  status: string | null;
  onExport: () => void;
  onImport: (text: string, fileName: string) => void;
  onClose: () => void;
}

/**
 * Floating support panel shown only while debug mode is on. It exports the
 * exact worker configuration plus the source image, and can replay a saved
 * snapshot so a reported issue is reproducible byte-for-byte.
 */
export const DebugPanel: React.FC<DebugPanelProps> = ({
  fileName,
  dimensions,
  groupCount,
  regionCount,
  featureCount,
  recolorMode,
  groupingDistance,
  status,
  onExport,
  onImport,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      onImport(await file.text(), file.name);
    } finally {
      // Allow re-importing the same file after a failed attempt.
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section
      data-testid="debug-panel"
      aria-label="Debug configuration"
      className="fixed top-14 right-4 z-[150] w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-ink/15 bg-white p-4 text-sm text-ink shadow-2xl"
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-ui-sm font-black uppercase tracking-widest">
            <i className="fa-solid fa-bug mr-2 text-accent"></i>Debug mode
          </h3>
          <p className="mt-1 text-2xs text-muted">
            Export the exact config and source image so an issue can be replayed.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close debug panel"
          className="rounded-lg px-2 py-1 text-muted hover:bg-slate-100"
        >
          <i className="fa-solid fa-xmark"></i>
        </button>
      </div>

      <dl data-testid="debug-summary" className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-2.5 text-2xs">
        <dt className="text-muted">Image</dt>
        <dd className="truncate font-semibold" title={fileName}>{fileName || '—'}</dd>
        <dt className="text-muted">Size</dt>
        <dd>{dimensions ? `${dimensions.width} × ${dimensions.height}` : 'unknown'}</dd>
        <dt className="text-muted">Method</dt>
        <dd className="uppercase">{recolorMode}</dd>
        <dt className="text-muted">Distance</dt>
        <dd>{groupingDistance}</dd>
        <dt className="text-muted">Groups</dt>
        <dd>{groupCount} · {regionCount} regions · {featureCount} features</dd>
      </dl>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onExport}
          disabled={!fileName}
          data-testid="debug-export"
          className="flex-1 rounded-lg bg-ink px-3 py-2 text-ui-xs font-bold uppercase tracking-widest text-white shadow-sm hover:bg-black disabled:opacity-40"
        >
          <i className="fa-solid fa-file-arrow-down mr-2"></i>Export config
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          data-testid="debug-import-button"
          className="flex-1 rounded-lg border border-ink/15 bg-white px-3 py-2 text-ui-xs font-bold uppercase tracking-widest hover:bg-slate-50"
        >
          <i className="fa-solid fa-file-arrow-up mr-2"></i>Load config
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          data-testid="debug-import"
          aria-label="Load debug config file"
          onChange={handleFile}
        />
      </div>

      {status && (
        <p data-testid="debug-status" role="status" className="mt-3 rounded-lg bg-accent/10 px-2.5 py-2 text-2xs leading-snug text-ink">
          {status}
        </p>
      )}
    </section>
  );
};
