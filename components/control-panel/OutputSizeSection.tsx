import React from 'react';
import type { PixelArtConfig } from '../../types';
import { ExpandableInfoBox, SectionHeader } from './ControlPanelUi';

interface OutputSizeSectionProps {
  upscaleFactor: number | 'NS';
  setUpscaleFactor: (value: number | 'NS') => void;
  disableScaling: boolean;
  isSvg: boolean;
  pixelArtConfig: PixelArtConfig;
  activeInfos: Set<string>;
  toggleInfo: (key: string) => void;
}

export const OutputSizeSection: React.FC<OutputSizeSectionProps> = ({
  upscaleFactor,
  setUpscaleFactor,
  disableScaling,
  isSvg,
  pixelArtConfig,
  activeInfos,
  toggleInfo,
}) => (
  <div className="flex flex-col gap-0.25">
    <SectionHeader
      title="Output Size"
      disabledStyle={disableScaling}
      infoKey="scale"
      isInfoActive={activeInfos.has('scale')}
      onInfoToggle={() => toggleInfo('scale')}
      rightElement={
        <span className={`font-mono bg-accent/10 px-1.5 py-0.5 rounded text-2xs ${disableScaling ? 'text-slate-300' : 'text-accent'}`}>
          {upscaleFactor === 'NS' ? 'AUTO' : `${upscaleFactor}X`}
        </span>
      }
    />

    <ExpandableInfoBox isOpen={activeInfos.has('scale')}>
      {isSvg ? (
        <><div className="flex items-center gap-control text-amber-600 font-bold mb-1"><i className="fa-solid fa-triangle-exclamation"></i><span>SVG detected</span></div>Scaling is disabled; SVGs maintain infinite resolution.</>
      ) : pixelArtConfig.enabled ? (
        <><div className="flex items-center gap-control text-blue-600 font-bold mb-1"><i className="fa-solid fa-cube"></i><span>Pixel Art Mode Active</span></div>Scale value is used as maximum dimension. The largest integer scale that fits will be applied.</>
      ) : (
        'Resizes to NationStates dimensions (535x355px or 321x568px), with automatic further compression if file size exceeds 150kb.'
      )}
    </ExpandableInfoBox>

    <div className={`grid grid-cols-4 gap-tight.5 transition-opacity ${disableScaling ? 'opacity-40 pointer-events-none' : ''}`}>
      {[1, 2, 4].map((factor) => (
        <button
          key={factor}
          onClick={() => setUpscaleFactor(factor)}
          className={`px-1 py-1 rounded-lg text-2xs font-bold uppercase transition-all border ${upscaleFactor === factor ? 'bg-ink text-white border-ink shadow-md' : 'bg-white text-ink border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
        >
          {factor}X
        </button>
      ))}
      <button
        onClick={() => setUpscaleFactor('NS')}
        className={`px-1 py-1 rounded-lg text-2xs font-bold uppercase transition-all border ${upscaleFactor === 'NS' ? 'bg-ink text-white border-ink shadow-md' : 'bg-white text-ink border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
      >
        Auto
      </button>
    </div>
  </div>
);
