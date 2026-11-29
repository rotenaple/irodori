import React, { useState, useRef, useEffect, useId } from 'react';
import { TintSettings, ColorInstance } from '../types';
import { applyTintToHex, hslToHex } from '../utils/colorUtils';
import { useModalA11y } from '../hooks/useModalA11y';

interface TintModalProps {
  groupId: string;
  baseHue: number;
  currentSettings: TintSettings | undefined;
  colorMembers: ColorInstance[];
  /** Group representative hex, needed to tint achromatic groups. */
  representativeHex?: string;
  /** Group hue coherence; suppresses meaningless per-member hue offsets. */
  groupHasHue?: boolean;
  /** Optional per-member base hue, used for supergroup previews. */
  memberBaseHues?: Record<string, number>;
  /** Optional per-swatch group representative for supergroup previews. */
  memberRepresentatives?: Record<string, string>;
  /** Optional per-swatch hue coherence for supergroup previews. */
  memberGroupHasHue?: Record<string, boolean>;
  showPreviews?: boolean;
  onChange: (settings: TintSettings | null) => void;
  onClose: () => void;
}

export const TintModal: React.FC<TintModalProps> = ({
  groupId: _groupId, baseHue, currentSettings, colorMembers, representativeHex, groupHasHue, memberBaseHues, memberRepresentatives, memberGroupHasHue, showPreviews = true, onChange, onClose
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalA11y(containerRef, onClose);

  // Initialize with current settings or defaults
  const [hue, setHue] = useState(currentSettings?.hue ?? Math.round(baseHue));
  const [saturation, setSaturation] = useState(currentSettings?.saturation ?? 0);
  const [lightness, setLightness] = useState(currentSettings?.lightness ?? 0);
  const [hueForce, setHueForce] = useState(currentSettings?.hueForce ?? 100);
  const [saturationForce, setSaturationForce] = useState(currentSettings?.saturationForce ?? 100);
  const [lightnessForce, setLightnessForce] = useState(currentSettings?.lightnessForce ?? 100);

  // Draw hue spectrum canvas (1D rainbow)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    for (let x = 0; x < width; x++) {
      const h = (x / width) * 360;
      ctx.fillStyle = `hsl(${h}, 100%, 50%)`;
      ctx.fillRect(x, 0, 1, height);
    }
    
    // Draw tick marks at current hue
    const x = Math.round((hue / 360) * width);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(x - 1, 0, 2, height);
  }, [hue]);

  const handleCanvasInteract = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? (e as React.TouchEvent).touches[0].clientX : (e as React.MouseEvent).clientX;
    const x = Math.max(0, Math.min(canvas.width - 1, ((clientX - rect.left) / rect.width) * canvas.width));
    const newHue = Math.round((x / canvas.width) * 360);
    setHue(newHue);
  };

  const currentTint: TintSettings = {
    hue,
    saturation,
    lightness,
    hueForce,
    saturationForce,
    lightnessForce,
    representativeHex,
    groupHasHue,
  };

  // Preview and output must use the exact same transform. The previous
  // local implementation used different saturation/lightness scaling and
  // ignored the group's base hue, so the preview did not match the result.
  const applyTintToColor = (hex: string): string =>
    applyTintToHex(hex, memberBaseHues?.[hex.toLowerCase()] ?? baseHue, {
      ...currentTint,
      // Each preview swatch belongs to a group whose own canonical colour is
      // the representative; using a single group's hex would misjudge whether
      // other groups are achromatic.
      representativeHex: memberRepresentatives?.[hex.toLowerCase()]
        ?? (memberBaseHues ? hex : representativeHex),
      groupHasHue: memberGroupHasHue?.[hex.toLowerCase()] ?? groupHasHue,
    });

  const originalHex = hslToHex(baseHue, 70, 50);
  const previewHex = applyTintToColor(originalHex);

  const handleApply = () => {
    onChange({ hue, saturation, lightness, hueForce, saturationForce, lightnessForce });
    onClose();
  };

  const handleReset = () => {
    onChange(null);
    onClose();
  };

  return (
    <div
      className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md sm:max-w-lg md:max-w-2xl flex flex-col overflow-hidden max-h-[90vh]"
      onClick={e => e.stopPropagation()}
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
        <h3 id={titleId} className="text-xs font-bold uppercase tracking-widest text-slate-500">Tint Settings</h3>
        <button onClick={onClose} aria-label="Close tint settings" className="w-8 h-8 rounded-full bg-slate-50 text-slate-400 flex items-center justify-center hover:bg-slate-100 hover:text-slate-600 transition-colors">
          <i className="fa-solid fa-xmark text-sm"></i>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 scrollbar-thin">
        <div className="space-y-4">
          {/* Compact Color Preview - Original | Tinted side by side */}
          {showPreviews && (
          <div className="grid grid-cols-2 gap-control">
            {/* Original Colors */}
            <div className="space-y-1">
              <div className="text-3xs font-bold uppercase text-slate-400 text-center">Original</div>
              <div className="flex gap-0.5 h-12 rounded-lg overflow-hidden border border-slate-200 shadow-inner">
                {colorMembers && colorMembers.length > 0 ? (
                  colorMembers.slice(0, 12).map((color, idx) => (
                    <div 
                      key={idx}
                      className="flex-1"
                      style={{ backgroundColor: color.hex }}
                      title={color.hex}
                    />
                  ))
                ) : (
                  <div className="flex-1" style={{ backgroundColor: originalHex }} />
                )}
              </div>
            </div>
            
            {/* Tinted Colors */}
            <div className="space-y-1">
              <div className="text-3xs font-bold uppercase text-slate-400 text-center">Tinted</div>
              <div className="flex gap-0.5 h-12 rounded-lg overflow-hidden border border-slate-200 shadow-inner">
                {colorMembers && colorMembers.length > 0 ? (
                  colorMembers.slice(0, 12).map((color, idx) => (
                    <div 
                      key={idx}
                      className="flex-1"
                      style={{ backgroundColor: applyTintToColor(color.hex) }}
                      title={applyTintToColor(color.hex)}
                    />
                  ))
                ) : (
                  <div className="flex-1" style={{ backgroundColor: previewHex }} />
                )}
              </div>
            </div>
          </div>
          )}

          {/* Unified Hue Picker - 1D rainbow */}
          <div className="space-y-2">
            <div className="text-ui-xs font-bold uppercase text-slate-600 tracking-wide">Hue</div>
            <canvas
              ref={canvasRef} width={400} height={40}
              role="img"
              aria-label="Hue spectrum"
              className="w-full rounded-xl border border-slate-200 cursor-crosshair shadow-sm block"
              onMouseDown={handleCanvasInteract}
              onMouseMove={(e) => e.buttons === 1 && handleCanvasInteract(e)}
              onTouchMove={handleCanvasInteract}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-control sm:gap-x-4">
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Value</span>
                <input 
                  type="number" min="0" max="360" value={hue}
                  aria-label="Hue"
                  data-autofocus
                  onChange={(e) => setHue(Math.max(0, Math.min(360, parseInt(e.target.value) || 0)))}
                  className="flex-1 bg-white border border-slate-200 rounded-md py-1 px-2 text-center font-mono text-xs text-slate-600 h-7 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="text-3xs text-slate-400"></span>
              </div>
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Strength</span>
                <input 
                  type="range" min="0" max="100" step="1" value={hueForce}
                  aria-label="Hue strength slider"
                  onChange={(e) => setHueForce(parseInt(e.target.value))}
                  className="custom-slider flex-1"
                />
                <input 
                  type="number" min="0" max="100" value={hueForce}
                  aria-label="Hue strength"
                  onChange={(e) => setHueForce(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-white border border-slate-200 rounded-md py-0.5 text-center font-mono text-2xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>
          </div>

          {/* Saturation */}
          <div className="space-y-2">
            <div className="text-ui-xs font-bold uppercase text-slate-600 tracking-wide">Saturation</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-control sm:gap-x-4">
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Value</span>
                <input 
                  type="range" min="-100" max="100" step="1" value={saturation}
                  aria-label="Saturation slider"
                  onChange={(e) => setSaturation(parseInt(e.target.value))}
                  className="custom-slider flex-1"
                />
                <input 
                  type="number" min="-100" max="100" value={saturation}
                  aria-label="Saturation"
                  onChange={(e) => setSaturation(Math.max(-100, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-white border border-slate-200 rounded-md py-0.5 text-center font-mono text-2xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Strength</span>
                <input 
                  type="range" min="0" max="100" step="1" value={saturationForce}
                  aria-label="Saturation strength slider"
                  onChange={(e) => setSaturationForce(parseInt(e.target.value))}
                  className="custom-slider flex-1"
                />
                <input 
                  type="number" min="0" max="100" value={saturationForce}
                  aria-label="Saturation strength"
                  onChange={(e) => setSaturationForce(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-white border border-slate-200 rounded-md py-0.5 text-center font-mono text-2xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>
          </div>

          {/* Lightness */}
          <div className="space-y-2">
            <div className="text-ui-xs font-bold uppercase text-slate-600 tracking-wide">Lightness</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-control sm:gap-x-4">
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Value</span>
                <input 
                  type="range" min="-100" max="100" step="1" value={lightness}
                  aria-label="Lightness slider"
                  onChange={(e) => setLightness(parseInt(e.target.value))}
                  className="custom-slider flex-1"
                />
                <input 
                  type="number" min="-100" max="100" value={lightness}
                  aria-label="Lightness"
                  onChange={(e) => setLightness(Math.max(-100, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-white border border-slate-200 rounded-md py-0.5 text-center font-mono text-2xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
              <div className="flex items-center gap-control">
                <span className="text-3xs text-slate-500 w-12">Strength</span>
                <input 
                  type="range" min="0" max="100" step="1" value={lightnessForce}
                  aria-label="Lightness strength slider"
                  onChange={(e) => setLightnessForce(parseInt(e.target.value))}
                  className="custom-slider flex-1"
                />
                <input 
                  type="number" min="0" max="100" value={lightnessForce}
                  aria-label="Lightness strength"
                  onChange={(e) => setLightnessForce(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-white border border-slate-200 rounded-md py-0.5 text-center font-mono text-2xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="p-5 border-t border-slate-100 bg-slate-50/50 flex items-center gap-3">
        {currentSettings && (
          <button
            onClick={handleReset}
            className="h-11 px-4 bg-white text-red-500 border border-red-100 rounded-xl font-bold uppercase tracking-widest text-3xs shadow-sm active:scale-[0.98] transition-all hover:bg-red-50 flex items-center justify-center gap-control whitespace-nowrap"
            title="Remove tint from this group"
          >
            Reset
          </button>
        )}
        <button 
          onClick={handleApply} 
          className="flex-1 bg-ink text-white rounded-xl h-11 font-bold uppercase tracking-widest text-ui-xs shadow-lg active:scale-[0.98] transition-all hover:bg-black flex items-center justify-center gap-control"
        >
          <i className="fa-solid fa-check"></i> Apply Tint
        </button>
      </div>
    </div>
  );
};
