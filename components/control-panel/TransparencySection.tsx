import React from 'react';
import { ExpandableInfoBox, SectionHeader, SliderControl } from './ControlPanelUi';

interface TransparencySectionProps {
  image: string | null;
  hasTransparency: boolean;
  isSvg: boolean;
  preserveTransparency: boolean;
  setPreserveTransparency: (value: boolean) => void;
  alphaSmoothness: number;
  setAlphaSmoothness: (value: number) => void;
  activeInfos: Set<string>;
  toggleInfo: (key: string) => void;
}

export const TransparencySection: React.FC<TransparencySectionProps> = ({
  image,
  hasTransparency,
  isSvg,
  preserveTransparency,
  setPreserveTransparency,
  alphaSmoothness,
  setAlphaSmoothness,
  activeInfos,
  toggleInfo,
}) => {
  if (!image || !hasTransparency || isSvg) return null;

  return (
    <div className="space-y-2">
      <SectionHeader
        title="Transparency"
        isEnabled={preserveTransparency}
        onToggleEnabled={() => setPreserveTransparency(!preserveTransparency)}
        disabledStyle={!preserveTransparency}
        infoKey="transparency"
        isInfoActive={activeInfos.has('transparency')}
        onInfoToggle={() => toggleInfo('transparency')}
      />

      <ExpandableInfoBox isOpen={activeInfos.has('transparency')}>
        Controls how transparent areas are handled during processing.
      </ExpandableInfoBox>

      <div className={`transition-opacity ${!preserveTransparency ? 'opacity-40 pointer-events-none' : ''}`}>
        <div className="space-y-2">
          <SliderControl
            label="Alpha Smoothing"
            value={alphaSmoothness}
            max={100}
            step={5}
            onChange={setAlphaSmoothness}
            infoKey="alpha"
            description="Controls transparency edge smoothing. 0% = sharp edges (preserves exact alpha), 100% = smooth edges (interpolated alpha)."
            isInfoOpen={activeInfos.has('alpha')}
            onInfoToggle={() => toggleInfo('alpha')}
          />
        </div>
      </div>
    </div>
  );
};
