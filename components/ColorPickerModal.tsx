import React, { useState, useRef, useEffect, useId, useMemo } from 'react';
import { rgbToHex, hexToRgb, rgbToHsl, hslToRgb, HTML_COLORS } from '../utils/colorUtils';
import { PALETTES } from '../constants/palettes';
import { ColorInstance } from '../types';
import { getCachedHueLightnessGradients, generateSaturationGradient } from '../utils/gradientCache';
import { useModalA11y } from '../hooks/useModalA11y';
import {
  hueToPerceptual,
  lightnessToY,
  perceptualToHue,
  yToLightness,
} from '../utils/colorPickerCurves';

interface ColorPickerModalProps {
  currentHex: string;
  onChange: (hex: string) => void;
  onClose: () => void;
  title: string;
  mode: 'spectrum' | 'sampled';
  suggestions?: (string | ColorInstance)[];
  showNoneOption?: boolean;
}

export const ColorPickerModal: React.FC<ColorPickerModalProps> = ({
  currentHex, onChange, onClose, title, mode, suggestions = [], showNoneOption = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const grayscaleCanvasRef = useRef<HTMLCanvasElement>(null);
  const satCanvasRef = useRef<HTMLCanvasElement>(null);
  useModalA11y(containerRef, onClose);
  const [paletteTab, setPaletteTab] = useState<'classic' | 'bright'>('classic');
  const [colorMode, setColorMode] = useState<'rgb' | 'hsl'>('rgb');
  const [rgbValues, setRgbValues] = useState({ r: 0, g: 0, b: 0 });
  const [hslValues, setHslValues] = useState({ h: 0, s: 0, l: 0 });
  const [hexDraft, setHexDraft] = useState(currentHex.toUpperCase());

  const applyRgb = (rgb: { r: number; g: number; b: number }) => {
    setRgbValues(rgb);
    setHslValues(rgbToHsl(rgb.r, rgb.g, rgb.b));
    setHexDraft(rgbToHex(rgb.r, rgb.g, rgb.b).toUpperCase());
  };

  const applyHsl = (hsl: { h: number; s: number; l: number }) => {
    setHslValues(hsl);
    const rgb = hslToRgb(hsl.h, hsl.s, hsl.l);
    setRgbValues(rgb);
    setHexDraft(rgbToHex(rgb.r, rgb.g, rgb.b).toUpperCase());
  };

  // Initialize state from currentHex
  useEffect(() => {
    const rgb = hexToRgb(currentHex) || { r: 0, g: 0, b: 0 };
    applyRgb(rgb);
  }, [currentHex]);

  // Draw main Hue x Lightness canvas using pre-baked gradients (optimized)
  // Uses dual-layer approach: saturated (S=100%) + grayscale (S=0%) overlay
  useEffect(() => {
    if (mode !== 'spectrum') return;
    const canvas = canvasRef.current;
    const grayscaleCanvas = grayscaleCanvasRef.current;
    if (!canvas || !grayscaleCanvas) return;
    const ctx = canvas.getContext('2d');
    const grayCtx = grayscaleCanvas.getContext('2d');
    if (!ctx || !grayCtx) return;

    const { width, height } = canvas;
    // Get both pre-baked gradients from cache (generated once, reused)
    const { saturated, grayscale } = getCachedHueLightnessGradients(width, height);
    ctx.putImageData(saturated, 0, 0);
    grayCtx.putImageData(grayscale, 0, 0);
  }, [mode]); // Only redraws on mode change!

  // Draw Saturation slider canvas with perceptual scaling (optimized with ImageData)
  useEffect(() => {
    if (mode !== 'spectrum') return;
    const canvas = satCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    // Use direct pixel manipulation instead of gradient color stops
    // This is faster as it avoids string parsing and gradient interpolation
    const imageData = generateSaturationGradient(width, height, hslValues.h, hslValues.l);
    ctx.putImageData(imageData, 0, 0);
  }, [mode, hslValues.h, hslValues.l]);

  const handleInteract = (e: React.MouseEvent | React.TouchEvent) => {
    if (mode !== 'spectrum') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? (e as React.TouchEvent).touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? (e as React.TouchEvent).touches[0].clientY : (e as React.MouseEvent).clientY;
    const xRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    const newH = perceptualToHue(xRatio);
    applyHsl({ h: newH, s: hslValues.s, l: yToLightness(yRatio) });
  };

  const handleSatInteract = (e: React.MouseEvent | React.TouchEvent) => {
    if (mode !== 'spectrum') return;
    const canvas = satCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientY = 'touches' in e ? (e as React.TouchEvent).touches[0].clientY : (e as React.MouseEvent).clientY;
    const yRatio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    // Perceptual saturation: S = 100 * (1 - y)^0.5
    const gammaSat = 0.5;
    const newS = 100 * Math.pow(1 - yRatio, gammaSat);
    applyHsl({ ...hslValues, s: newS });
  };

  // All three representations are kept in sync, so switching RGB/HSL or
  // typing a hex value never changes the color unexpectedly.
  const computedHex = useMemo(
    () => rgbToHex(rgbValues.r, rgbValues.g, rgbValues.b),
    [rgbValues]
  );

  const updateRGB = (channel: 'r' | 'g' | 'b', value: string) => {
    let num = parseInt(value);
    if (isNaN(num)) num = 0;
    applyRgb({ ...rgbValues, [channel]: Math.max(0, Math.min(255, num)) });
  };

  const updateHSL = (channel: 'h' | 's' | 'l', value: string) => {
    let num = parseFloat(value);
    if (isNaN(num)) num = 0;
    let next: { h: number; s: number; l: number };
    if (channel === 'h') {
      next = { ...hslValues, h: Math.max(0, Math.min(359, num)) };
    } else if (channel === 's') {
      next = { ...hslValues, s: Math.max(0, Math.min(100, num)) };
    } else {
      next = { ...hslValues, l: Math.max(0, Math.min(100, num)) };
    }
    applyHsl(next);
  };

  const normalizeHexInput = (value: string): { r: number; g: number; b: number } | null => {
    let candidate = value.trim();
    if (!candidate) return null;
    if (!candidate.startsWith('#')) candidate = `#${candidate}`;
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(candidate);
    if (short) {
      candidate = `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
    }
    return hexToRgb(candidate);
  };

  const commitHexDraft = () => {
    const rgb = normalizeHexInput(hexDraft);
    if (rgb) {
      applyRgb(rgb);
    } else {
      setHexDraft(computedHex.toUpperCase());
    }
  };

  const processedSuggestions = useMemo(() => {
    if (mode !== 'sampled') return [];

    // Normalize suggestions to ColorInstance-like objects
    const normalized = suggestions.map(s => {
      if (typeof s === 'string') {
        return { hex: s.toLowerCase(), percentage: undefined, score: undefined };
      }
      return { hex: s.hex.toLowerCase(), percentage: s.percentage, score: s.score };
    });

    const seen = new Set<string>();
    const unique = normalized.filter(s => {
      if (seen.has(s.hex)) return false;
      seen.add(s.hex);
      return true;
    });

    return unique.map(s => ({
      ...s,
      name: HTML_COLORS[s.hex] || null
    })).slice(0, 30);
  }, [mode, suggestions]);

  return (
    <div
      className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md md:max-w-2xl lg:max-w-3xl flex flex-col overflow-hidden max-h-[90vh]"
      onClick={e => e.stopPropagation()}
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
        <h3 id={titleId} className="text-xs font-bold uppercase tracking-widest text-slate-500">{title}</h3>
        <button onClick={onClose} aria-label="Close color picker" className="w-8 h-8 rounded-full bg-slate-50 text-slate-400 flex items-center justify-center hover:bg-slate-100 hover:text-slate-600 transition-colors">
          <i className="fa-solid fa-xmark text-sm"></i>
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col relative bg-white">
        {mode === 'spectrum' ? (
          <>
            <div className="px-5 pt-5 pb-3 shrink-0 relative z-10 shadow-[0_4px_20px_-12px_rgba(0,0,0,0.05)]">
              <div className="flex flex-col lg:flex-row gap-4 mb-4">
                <div className="lg:w-1/2 flex gap-control">
                  <div className="flex-1 relative">
                    <canvas
                      ref={canvasRef} width={400} height={100}
                      role="img"
                      aria-label="Hue and lightness spectrum"
                      className="w-full h-24 lg:h-full rounded-xl border border-slate-200 cursor-crosshair shadow-sm block"
                      onMouseDown={handleInteract}
                      onMouseMove={(e) => e.buttons === 1 && handleInteract(e)}
                      onTouchMove={handleInteract}
                    />
                    <canvas
                      ref={grayscaleCanvasRef} width={400} height={100}
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-24 lg:h-full rounded-xl pointer-events-none"
                      style={{ opacity: (100 - hslValues.s) / 100 }}
                    />
                    <div
                      className="absolute w-5 h-5 rounded-full shadow-[0_0_0_2px_white,0_0_4px_rgba(0,0,0,0.5)] pointer-events-none"
                      style={{
                        left: `${hueToPerceptual(hslValues.h) * 100}%`,
                        top: `${lightnessToY(hslValues.l)}%`,
                        transform: 'translate(-50%, -50%)',
                        backgroundColor: computedHex
                      }}
                    />
                  </div>
                  <div className="w-6 relative shrink-0">
                    <canvas
                      ref={satCanvasRef} width={24} height={100}
                      role="img"
                      aria-label="Saturation spectrum"
                      className="w-full h-24 lg:h-full rounded-lg border border-slate-200 cursor-pointer shadow-sm block"
                      onMouseDown={handleSatInteract}
                      onMouseMove={(e) => e.buttons === 1 && handleSatInteract(e)}
                      onTouchMove={handleSatInteract}
                    />
                    <div
                      className="absolute left-0 right-0 h-1.5 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.2)] pointer-events-none"
                      style={{
                        top: `${(() => {
                          // Inverse of S = 100 * (1 - y)^0.5 => y = 1 - (S/100)^2
                          const gammaSat = 0.5;
                          return (1 - Math.pow(hslValues.s / 100, 1 / gammaSat)) * 100;
                        })()}%`,
                        transform: 'translateY(-50%)'
                      }}
                    />
                  </div>
                </div>

                <div className="lg:w-1/2 bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg border border-slate-200 shadow-sm shrink-0" style={{ backgroundColor: computedHex }} />
                    <div className="flex-1 flex items-center gap-3">
                      <span className="text-2xs font-bold uppercase text-slate-400 shrink-0">Hex</span>
                      <input
                        type="text"
                        value={hexDraft}
                        aria-label="Hex color"
                        data-autofocus
                        onChange={(e) => setHexDraft(e.target.value)}
                        onBlur={commitHexDraft}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitHexDraft();
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            setHexDraft(computedHex.toUpperCase());
                          }
                        }}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono text-sm text-slate-700 focus:border-accent transition-colors"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex gap-tight bg-slate-100 p-1 rounded-lg mb-2">
                      <button onClick={() => setColorMode('rgb')} className={`px-3 py-1 text-2xs font-bold uppercase rounded-md transition-all flex-1 text-center ${colorMode === 'rgb' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>RGB</button>
                      <button onClick={() => setColorMode('hsl')} className={`px-3 py-1 text-2xs font-bold uppercase rounded-md transition-all flex-1 text-center ${colorMode === 'hsl' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>HSL</button>
                    </div>
                    {colorMode === 'rgb' ? (
                      <>
                        {(['r', 'g', 'b'] as const).map(c => (
                          <div key={c} className="flex items-center gap-control">
                            <span className="w-3 text-2xs font-bold uppercase text-slate-400">{c}</span>
                            <div className="flex-1 h-5 flex items-center">
                              <input
                                type="range" min="0" max="255" value={rgbValues[c]} onChange={(e) => updateRGB(c, e.target.value)} className="custom-slider" aria-label={`${c.toUpperCase()} channel slider`}
                                style={{
                                  background: c === 'r'
                                    ? `linear-gradient(90deg, rgb(0, ${rgbValues.g}, ${rgbValues.b}), rgb(255, ${rgbValues.g}, ${rgbValues.b}))`
                                    : c === 'g'
                                      ? `linear-gradient(90deg, rgb(${rgbValues.r}, 0, ${rgbValues.b}), rgb(${rgbValues.r}, 255, ${rgbValues.b}))`
                                      : `linear-gradient(90deg, rgb(${rgbValues.r}, ${rgbValues.g}, 0), rgb(${rgbValues.r}, ${rgbValues.g}, 255))`
                                }}
                              />
                            </div>
                            <input
                              type="number"
                              value={rgbValues[c]}
                              aria-label={`${c.toUpperCase()} channel`}
                              onChange={(e) => updateRGB(c, e.target.value)}
                              className="w-10 bg-white border border-slate-200 rounded-md py-0 text-center font-mono text-xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                          </div>
                        ))}
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-control">
                          <span className="w-3 text-2xs font-bold uppercase text-slate-400">H</span>
                          <div className="flex-1 h-5 flex items-center">
                            <input
                              type="range" min="0" max="359" step="1" value={hslValues.h} onChange={(e) => updateHSL('h', e.target.value)} className="custom-slider" aria-label="Hue slider"
                              style={{ background: `linear-gradient(to right, hsl(0, ${hslValues.s}%, ${hslValues.l}%), hsl(60, ${hslValues.s}%, ${hslValues.l}%), hsl(120, ${hslValues.s}%, ${hslValues.l}%), hsl(180, ${hslValues.s}%, ${hslValues.l}%), hsl(240, ${hslValues.s}%, ${hslValues.l}%), hsl(300, ${hslValues.s}%, ${hslValues.l}%), hsl(360, ${hslValues.s}%, ${hslValues.l}%))` }}
                            />
                          </div>
                          <input
                            type="number"
                            value={Math.round(hslValues.h)}
                            aria-label="Hue"
                            onChange={(e) => updateHSL('h', e.target.value)}
                            className="w-10 bg-white border border-slate-200 rounded-md py-0 text-center font-mono text-xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                        <div className="flex items-center gap-control">
                          <span className="w-3 text-2xs font-bold uppercase text-slate-400">S</span>
                          <div className="flex-1 h-5 flex items-center">
                            <input
                              type="range" min="0" max="100" step="1" value={hslValues.s} onChange={(e) => updateHSL('s', e.target.value)} className="custom-slider" aria-label="Saturation slider"
                              style={{ background: `linear-gradient(to right, hsl(${hslValues.h}, 0%, ${hslValues.l}%), hsl(${hslValues.h}, 100%, ${hslValues.l}%))` }}
                            />
                          </div>
                          <input
                            type="number"
                            value={Math.round(hslValues.s)}
                            aria-label="Saturation"
                            onChange={(e) => updateHSL('s', e.target.value)}
                            className="w-10 bg-white border border-slate-200 rounded-md py-0 text-center font-mono text-xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                        <div className="flex items-center gap-control">
                          <span className="w-3 text-2xs font-bold uppercase text-slate-400">L</span>
                          <div className="flex-1 h-5 flex items-center">
                            <input
                              type="range" min="0" max="100" step="1" value={hslValues.l} onChange={(e) => updateHSL('l', e.target.value)} className="custom-slider" aria-label="Lightness slider"
                              style={{ background: `linear-gradient(to right, hsl(${hslValues.h}, ${hslValues.s}%, 0%), hsl(${hslValues.h}, ${hslValues.s}%, 50%), hsl(${hslValues.h}, ${hslValues.s}%, 100%))` }}
                            />
                          </div>
                          <input
                            type="number"
                            value={Math.round(hslValues.l)}
                            aria-label="Lightness"
                            onChange={(e) => updateHSL('l', e.target.value)}
                            className="w-10 bg-white border border-slate-200 rounded-md py-0 text-center font-mono text-xs text-slate-600 h-6 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex gap-tight bg-slate-100 p-1 rounded-lg">
                <button onClick={() => setPaletteTab('classic')} className={`px-3 py-1 text-2xs font-bold uppercase rounded-md transition-all flex-1 text-center ${paletteTab === 'classic' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>Classic</button>
                <button onClick={() => setPaletteTab('bright')} className={`px-3 py-1 text-2xs font-bold uppercase rounded-md transition-all flex-1 text-center ${paletteTab === 'bright' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>Bright</button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 pb-5 scrollbar-thin">
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-control items-start mt-1">
                {PALETTES[paletteTab].map(p => (
                  <button key={p.hex} onClick={() => {
                    const rgb = hexToRgb(p.hex)!;
                    applyRgb(rgb);
                  }} className={`group p-1.5 rounded-lg border transition-all h-full flex flex-col ${computedHex.toLowerCase() === p.hex.toLowerCase() ? 'border-slate-400 bg-slate-50 shadow-sm' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`} title={p.name}>
                    <div className="w-full aspect-square rounded-md shadow-sm border border-black/5 mb-1.5 shrink-0" style={{ backgroundColor: p.hex }} />
                    <div className="text-2xs font-bold text-slate-500 text-center leading-3 uppercase w-full break-words">{p.name}</div>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 scrollbar-thin">
            <div className="space-y-4">
              <p className="text-xs text-slate-500 italic">Select a color from the image palette.</p>
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-8 gap-3">
                {processedSuggestions.map((s, idx) => (
                  <button key={idx} onClick={() => {
                    const rgb = hexToRgb(s.hex)!;
                    applyRgb(rgb);
                  }} className={`group p-1.5 rounded-xl border transition-all ${computedHex.toLowerCase() === s.hex.toLowerCase() ? 'border-ink/20 bg-slate-50 shadow-sm' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`} title={s.name || s.hex}>
                    <div className="w-full aspect-square rounded-lg mb-1 shadow-sm border border-black/5 relative group" style={{ backgroundColor: s.hex }}>
                      {s.percentage !== undefined && (
                        <div className="absolute -top-1 -right-1 bg-white/90 backdrop-blur-sm border border-slate-200 px-1 rounded text-3xs font-bold text-slate-600 shadow-sm opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                          {Math.round(s.percentage)}%
                        </div>
                      )}
                    </div>
                    <div className="text-2xs font-mono text-center text-slate-500 group-hover:text-slate-700 truncate leading-tight">
                      {s.name || s.hex.toUpperCase()}
                      {s.percentage !== undefined && (
                        <div className="text-3xs font-bold text-slate-400 mt-0.5">{Math.round(s.percentage)}%</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              {processedSuggestions.length === 0 && (
                <div className="text-center py-8 text-slate-400 text-xs border-2 border-dashed border-slate-100 rounded-xl">
                  No matching colors found in source
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="p-5 border-t border-slate-100 bg-slate-50/50 flex items-center gap-3">
        {showNoneOption && (
          <button
            onClick={() => {
              onChange('');
              onClose();
            }}
            className="h-11 px-4 bg-white text-red-500 border border-red-100 rounded-xl font-bold uppercase tracking-widest text-3xs shadow-sm active:scale-[0.98] transition-all hover:bg-red-50 flex items-center justify-center gap-control whitespace-nowrap"
            title="Cancel Recolor (Use original color)"
          >
            Reset
          </button>
        )}
        <button onClick={() => {
          onChange(computedHex);
          onClose();
        }} className="flex-1 bg-ink text-white rounded-xl h-11 font-bold uppercase tracking-widest text-ui-xs shadow-lg active:scale-[0.98] transition-all hover:bg-black flex items-center justify-center gap-control">
          <i className="fa-solid fa-check"></i> Apply Color
        </button>
      </div>
    </div>
  );
};
