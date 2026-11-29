import React from 'react';

interface HeaderProps {
  debugEnabled: boolean;
  onToggleDebug: () => void;
}

export const Header: React.FC<HeaderProps> = ({ debugEnabled, onToggleDebug }) => {
  return (
    <header className="bg-panel h-12 flex-none border-b border-ink/10 z-50">
      <nav className="w-full max-w-[1600px] mx-auto h-full px-6 md:px-16">
        <div className="flex items-center justify-between h-full gap-4">
          {/* Changed items-start to ensure left alignment, gap-0.5 for row spacing */}
          <div className="flex flex-col justify-center gap-0.5">
            <h1 className="text-ink text-xl font-black tracking-tighter leading-none uppercase">
              Irodori
            </h1>
            <h2 className="text-muted text-ui-lg font-medium tracking-widest leading-none uppercase" style={{ fontFamily: "'Kiwi Maru', serif" }}>
              いろどり
            </h2>
          </div>
          <button
            type="button"
            onClick={onToggleDebug}
            aria-pressed={debugEnabled}
            title="Toggle debug mode (export/load an exact reproduction config)"
            data-testid="debug-toggle"
            className={`flex items-center rounded-lg border px-2.5 py-1.5 text-2xs font-bold uppercase tracking-widest transition-colors ${
              debugEnabled
                ? 'border-accent bg-accent text-white'
                : 'border-ink/15 text-muted hover:bg-slate-100'
            }`}
          >
            <i className="fa-solid fa-bug mr-2"></i>Debug
          </button>
        </div>
      </nav>
    </header>
  );
};
