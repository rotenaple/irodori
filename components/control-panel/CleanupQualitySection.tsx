import React from 'react';
import type { PixelArtConfig } from '../../types';
import { ExpandableInfoBox, SectionHeader, SliderControl } from './ControlPanelUi';

interface CleanupQualitySectionProps {
  denoiseRadius: number;
  setDenoiseRadius: (value: number) => void;
  edgeProtection: number;
  setEdgeProtection: (value: number) => void;
  vertexInertia: number;
  setVertexInertia: (value: number) => void;
  smoothingLevels: number;
  setSmoothingLevels: (value: number) => void;
  disablePostProcessing: boolean;
  setDisablePostProcessing: (value: boolean) => void;
  isSvg: boolean;
  pixelArtConfig: PixelArtConfig;
  activeInfos: Set<string>;
  toggleInfo: (key: string) => void;
}

export const CleanupQualitySection: React.FC<CleanupQualitySectionProps> = ({
  denoiseRadius,
  setDenoiseRadius,
  edgeProtection,
  setEdgeProtection,
  vertexInertia,
  setVertexInertia,
  smoothingLevels,
  setSmoothingLevels,
  disablePostProcessing,
  setDisablePostProcessing,
  isSvg,
  pixelArtConfig,
  activeInfos,
  toggleInfo,
}) => {
  const cleanupControls = [
    { label: 'Remove Noise', val: denoiseRadius, set: setDenoiseRadius, max: 3, step: 1, info: 'denoise', desc: 'Removes grain and compression artifacts.' },
    { label: 'Edge Crispness', val: edgeProtection, set: setEdgeProtection, max: 100, step: 10, info: 'bleed', desc: 'Tightens color boundaries.' },
    { label: 'Corner Protection', val: vertexInertia, set: setVertexInertia, max: 100, step: 10, info: 'inertia', desc: 'Preserves sharp vertices.' },
    { label: 'Edge Smoothing', val: smoothingLevels, set: setSmoothingLevels, max: 100, step: 5, info: 'subpixel', desc: 'Applies anti-aliasing.' },
  ];

  return (
    <div className="space-y-2">
      <SectionHeader
        title="Cleanup & Quality"
        isEnabled={!disablePostProcessing}
        onToggleEnabled={() => setDisablePostProcessing(!disablePostProcessing)}
        toggleDisabled={isSvg || pixelArtConfig.enabled}
        disabledStyle={disablePostProcessing || isSvg || pixelArtConfig.enabled}
        infoKey={(isSvg || pixelArtConfig.enabled) ? 'disabled-pp' : undefined}
        isInfoActive={activeInfos.has('disabled-pp')}
        onInfoToggle={(isSvg || pixelArtConfig.enabled) ? () => toggleInfo('disabled-pp') : undefined}
      />

      {(isSvg || pixelArtConfig.enabled) && (
        <ExpandableInfoBox isOpen={activeInfos.has('disabled-pp')}>
          {isSvg ? (
            <><div className="flex items-center gap-control text-amber-600 font-bold mb-1"><i className="fa-solid fa-triangle-exclamation"></i><span>SVG detected</span></div>Processing is disabled to preserve original vector precision.</>
          ) : (
            <><div className="flex items-center gap-control text-blue-600 font-bold mb-1"><i className="fa-solid fa-cube"></i><span>Pixel Art Mode Active</span></div>Post-processing is disabled to maintain sharp pixel boundaries and avoid anti-aliasing.</>
          )}
        </ExpandableInfoBox>
      )}

      <div className={`space-y-2 transition-opacity ${disablePostProcessing || pixelArtConfig.enabled ? 'opacity-40 pointer-events-none' : ''}`}>
        {cleanupControls.map((control) => (
          <SliderControl
            key={control.label}
            label={control.label}
            value={control.val}
            onChange={control.set}
            max={control.max}
            step={control.step}
            infoKey={control.info}
            description={control.desc}
            isInfoOpen={activeInfos.has(control.info)}
            onInfoToggle={() => toggleInfo(control.info)}
          />
        ))}
      </div>
    </div>
  );
};
