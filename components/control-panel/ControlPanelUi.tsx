import React from 'react';

export const ExpandableInfoBox: React.FC<{ isOpen: boolean; children: React.ReactNode }> = ({ isOpen, children }) => (
  <div className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-in-out ${isOpen ? 'grid-rows-[1fr] opacity-100 mb-2' : 'grid-rows-[0fr] opacity-0 mb-0'}`}>
    <div className="overflow-hidden">
      <div className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-lg text-sm leading-relaxed text-slate-600 shadow-sm">
        {children}
      </div>
    </div>
  </div>
);

export interface SectionHeaderProps {
  title: string;
  isEnabled?: boolean;
  onToggleEnabled?: () => void;
  toggleDisabled?: boolean;
  infoKey?: string;
  isInfoActive?: boolean;
  onInfoToggle?: () => void;
  rightElement?: React.ReactNode;
  disabledStyle?: boolean;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title, isEnabled, onToggleEnabled, toggleDisabled, infoKey, isInfoActive, onInfoToggle, rightElement, disabledStyle
}) => (
  <div className="flex items-center gap-control mb-2 border-b border-ink/5 pb-1">
    {onToggleEnabled && (
      <button
        onClick={toggleDisabled ? undefined : onToggleEnabled}
        disabled={toggleDisabled}
        aria-label={`${isEnabled ? 'Disable' : 'Enable'} ${title}`}
        aria-pressed={Boolean(isEnabled)}
        className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 ease-in-out shrink-0 ${toggleDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${isEnabled ? 'bg-slate-600' : 'bg-slate-300'}`}
      >
        <div className={`w-3 h-3 bg-white rounded-full shadow-sm transform transition-transform duration-200 ${isEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
      </button>
    )}

    <div className="flex items-center gap-control flex-1 min-w-0">
      <h3 className={`text-ui-xs font-bold uppercase tracking-widest truncate ${disabledStyle ? 'text-gray-300' : 'text-gray-600'}`}>
        {title}
      </h3>
      {infoKey && onInfoToggle && (
        <button
          onClick={onInfoToggle}
          aria-label={`About ${title}`}
          className={`transition-colors ${isInfoActive ? 'text-accent' : disabledStyle ? 'text-slate-300' : 'text-ink/40 hover:text-accent'}`}
        >
          <i className="fa-solid fa-circle-info"></i>
        </button>
      )}
    </div>

    {rightElement && <div className="shrink-0">{rightElement}</div>}
  </div>
);

export interface SliderControlProps {
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
  infoKey: string;
  description: string;
  isInfoOpen: boolean;
  onInfoToggle: () => void;
  unit?: string;
}

export const SliderControl: React.FC<SliderControlProps> = ({
  label, value, min = 0, max, step, onChange, description, isInfoOpen, onInfoToggle, unit
}) => {
  const displayUnit = unit !== undefined ? unit : (max > 10 ? '%' : 'px');

  return (
    <div className="space-y-0.5">
      <div className="flex justify-between items-center text-2xs font-bold text-ink uppercase tracking-wide">
        <div className="flex items-center gap-control">
          <span>{label}</span>
          <button
            onClick={onInfoToggle}
            aria-label={`About ${label}`}
            className={`px-1 transition-colors ${isInfoOpen ? 'text-accent' : 'text-accent/70 hover:text-accent'}`}
          >
            <i className="fa-solid fa-circle-info"></i>
          </button>
        </div>
        <span className="text-accent font-mono bg-accent/10 px-1.5 py-0.5 rounded text-2xs">
          {value === 0 ? 'OFF' : `${value}${displayUnit}`}
        </span>
      </div>
      <ExpandableInfoBox isOpen={isInfoOpen}>{description}</ExpandableInfoBox>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(parseInt(event.target.value))}
        className="custom-slider"
      />
    </div>
  );
};
