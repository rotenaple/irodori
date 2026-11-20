import React, { useEffect, useState } from 'react';
import type { PixelArtConfig } from '../../types';
import { DualNumberInput } from '../DualNumberInput';
import { ExpandableInfoBox, SectionHeader } from './ControlPanelUi';

interface PixelArtSectionProps {
  image: string | null;
  isSvg: boolean;
  pixelArtConfig: PixelArtConfig;
  setPixelArtConfig: (value: PixelArtConfig | ((prev: PixelArtConfig) => PixelArtConfig)) => void;
  colorGroupingDistance: number;
  setColorGroupingDistance: (value: number) => void;
  imageDimensions: { width: number; height: number } | null;
  activeInfos: Set<string>;
  toggleInfo: (key: string) => void;
}

export const PixelArtSection: React.FC<PixelArtSectionProps> = ({
  image,
  isSvg,
  pixelArtConfig,
  setPixelArtConfig,
  colorGroupingDistance,
  setColorGroupingDistance,
  imageDimensions,
  activeInfos,
  toggleInfo,
}) => {
  const [pixelSizeMode, setPixelSizeMode] = useState<'size' | 'resolution'>('size');
  const maxPixelSize = imageDimensions
    ? Math.max(32, Math.floor(Math.min(imageDimensions.width, imageDimensions.height) / 4))
    : 32;

  useEffect(() => {
    if (!pixelArtConfig.enabled) return;
    if (pixelArtConfig.pixelWidth <= maxPixelSize && pixelArtConfig.pixelHeight <= maxPixelSize) return;
    setPixelArtConfig((prev) => ({
      ...prev,
      pixelWidth: Math.min(prev.pixelWidth, maxPixelSize),
      pixelHeight: Math.min(prev.pixelHeight, maxPixelSize),
    }));
  }, [maxPixelSize, pixelArtConfig.enabled, pixelArtConfig.pixelWidth, pixelArtConfig.pixelHeight, setPixelArtConfig]);

  if (!image || isSvg) return null;

  return (
    <div className="space-y-2">
      <SectionHeader
        title="Pixel Art Mode"
        isEnabled={pixelArtConfig.enabled}
        onToggleEnabled={() => {
          const willEnable = !pixelArtConfig.enabled;
          setPixelArtConfig((prev) => ({ ...prev, enabled: willEnable }));
          if (willEnable && colorGroupingDistance > 15) {
            setColorGroupingDistance(10);
          }
        }}
        infoKey="pixelart"
        isInfoActive={activeInfos.has('pixelart')}
        onInfoToggle={() => toggleInfo('pixelart')}
      />

      <ExpandableInfoBox isOpen={activeInfos.has('pixelart')}>
        Reduces image to distinct pixels by sampling majority color in each block.
      </ExpandableInfoBox>

      {pixelArtConfig.enabled && (
        <div className="space-y-2">
          <DualNumberInput
            label="Grid Settings"
            value1={pixelSizeMode === 'resolution' && imageDimensions
              ? Math.round(imageDimensions.width / pixelArtConfig.pixelWidth)
              : pixelArtConfig.pixelWidth}
            value2={pixelSizeMode === 'resolution' && imageDimensions
              ? Math.round(imageDimensions.height / pixelArtConfig.pixelHeight)
              : pixelArtConfig.pixelHeight}
            min1={1}
            max1={pixelSizeMode === 'resolution' && imageDimensions ? imageDimensions.width : maxPixelSize}
            min2={1}
            max2={pixelSizeMode === 'resolution' && imageDimensions ? imageDimensions.height : maxPixelSize}
            locked={pixelArtConfig.lockAspect}
            headerRight={
              <div className="flex bg-slate-200 rounded p-0.5 gap-0.5">
                <button
                  onClick={() => {
                    setPixelSizeMode('size');
                    setPixelArtConfig((prev) => ({
                      ...prev,
                      pixelWidth: Math.max(1, Math.round(prev.pixelWidth)),
                      pixelHeight: Math.max(1, Math.round(prev.pixelHeight)),
                    }));
                  }}
                  className={`px-1.5 py-0.5 text-3xs font-bold rounded transition-colors ${pixelSizeMode === 'size' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-600'}`}
                  title="Step by Pixel Size"
                >
                  PX
                </button>
                <button
                  onClick={() => {
                    setPixelSizeMode('resolution');
                    if (!imageDimensions) return;
                    setPixelArtConfig((prev) => {
                      const resW = Math.round(imageDimensions.width / prev.pixelWidth);
                      const resH = Math.round(imageDimensions.height / prev.pixelHeight);
                      return {
                        ...prev,
                        pixelWidth: imageDimensions.width / Math.max(1, resW),
                        pixelHeight: imageDimensions.height / Math.max(1, resH),
                      };
                    });
                  }}
                  className={`px-1.5 py-0.5 text-3xs font-bold rounded transition-colors ${pixelSizeMode === 'resolution' ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-600'}`}
                  title="Step by Resolution"
                >
                  RES
                </button>
              </div>
            }
            onValue1Change={(value) => {
              if (pixelSizeMode === 'resolution' && imageDimensions) {
                const targetRes = Math.max(1, value);
                const newPixelWidth = imageDimensions.width / targetRes;
                setPixelArtConfig((prev) => {
                  const newPixelHeight = prev.lockAspect ? newPixelWidth : prev.pixelHeight;
                  return {
                    ...prev,
                    pixelWidth: newPixelWidth,
                    pixelHeight: newPixelHeight,
                    offsetX: Math.min(prev.offsetX, Math.max(0, newPixelWidth - 1)),
                    offsetY: Math.min(prev.offsetY, Math.max(0, newPixelHeight - 1)),
                  };
                });
              } else {
                setPixelArtConfig((prev) => {
                  const newPixelHeight = prev.lockAspect ? value : prev.pixelHeight;
                  return {
                    ...prev,
                    pixelWidth: value,
                    pixelHeight: newPixelHeight,
                    offsetX: Math.min(prev.offsetX, Math.max(0, value - 1)),
                    offsetY: Math.min(prev.offsetY, Math.max(0, newPixelHeight - 1)),
                  };
                });
              }
            }}
            onValue2Change={(value) => {
              if (pixelSizeMode === 'resolution' && imageDimensions) {
                const targetRes = Math.max(1, value);
                const newPixelHeight = imageDimensions.height / targetRes;
                setPixelArtConfig((prev) => {
                  const newPixelWidth = prev.lockAspect ? newPixelHeight : prev.pixelWidth;
                  return {
                    ...prev,
                    pixelHeight: newPixelHeight,
                    pixelWidth: newPixelWidth,
                    offsetX: Math.min(prev.offsetX, Math.max(0, newPixelWidth - 1)),
                    offsetY: Math.min(prev.offsetY, Math.max(0, newPixelHeight - 1)),
                  };
                });
              } else {
                setPixelArtConfig((prev) => {
                  const newPixelWidth = prev.lockAspect ? value : prev.pixelWidth;
                  return {
                    ...prev,
                    pixelHeight: value,
                    pixelWidth: newPixelWidth,
                    offsetX: Math.min(prev.offsetX, Math.max(0, newPixelWidth - 1)),
                    offsetY: Math.min(prev.offsetY, Math.max(0, value - 1)),
                  };
                });
              }
            }}
            onIncrement1={pixelSizeMode === 'resolution' ? () => {
              if (!imageDimensions) return;
              const targetRes = Math.round(imageDimensions.width / pixelArtConfig.pixelWidth) + 1;
              const newValue = Math.max(1, imageDimensions.width / targetRes);
              setPixelArtConfig((prev) => {
                const newPixelHeight = prev.lockAspect ? newValue : prev.pixelHeight;
                return {
                  ...prev,
                  pixelWidth: newValue,
                  pixelHeight: newPixelHeight,
                  offsetX: Math.min(prev.offsetX, Math.max(0, newValue - 1)),
                  offsetY: Math.min(prev.offsetY, Math.max(0, newPixelHeight - 1)),
                };
              });
            } : undefined}
            onDecrement1={pixelSizeMode === 'resolution' ? () => {
              if (!imageDimensions) return;
              const targetRes = Math.max(1, Math.round(imageDimensions.width / pixelArtConfig.pixelWidth) - 1);
              const newValue = Math.max(1, imageDimensions.width / targetRes);
              setPixelArtConfig((prev) => {
                const newPixelHeight = prev.lockAspect ? newValue : prev.pixelHeight;
                return {
                  ...prev,
                  pixelWidth: newValue,
                  pixelHeight: newPixelHeight,
                  offsetX: Math.min(prev.offsetX, Math.max(0, newValue - 1)),
                  offsetY: Math.min(prev.offsetY, Math.max(0, newPixelHeight - 1)),
                };
              });
            } : undefined}
            onIncrement2={pixelSizeMode === 'resolution' ? () => {
              if (!imageDimensions) return;
              const targetRes = Math.round(imageDimensions.height / pixelArtConfig.pixelHeight) + 1;
              const newValue = Math.max(1, imageDimensions.height / targetRes);
              setPixelArtConfig((prev) => {
                const newPixelWidth = prev.lockAspect ? newValue : prev.pixelWidth;
                return {
                  ...prev,
                  pixelHeight: newValue,
                  pixelWidth: newPixelWidth,
                  offsetX: Math.min(prev.offsetX, Math.max(0, newPixelWidth - 1)),
                  offsetY: Math.min(prev.offsetY, Math.max(0, newValue - 1)),
                };
              });
            } : undefined}
            onDecrement2={pixelSizeMode === 'resolution' ? () => {
              if (!imageDimensions) return;
              const targetRes = Math.max(1, Math.round(imageDimensions.height / pixelArtConfig.pixelHeight) - 1);
              const newValue = Math.max(1, imageDimensions.height / targetRes);
              setPixelArtConfig((prev) => {
                const newPixelWidth = prev.lockAspect ? newValue : prev.pixelWidth;
                return {
                  ...prev,
                  pixelHeight: newValue,
                  pixelWidth: newPixelWidth,
                  offsetX: Math.min(prev.offsetX, Math.max(0, newPixelWidth - 1)),
                  offsetY: Math.min(prev.offsetY, Math.max(0, newValue - 1)),
                };
              });
            } : undefined}
            onLockToggle={() => setPixelArtConfig((prev) => {
              const lockAspect = !prev.lockAspect;
              const pixelHeight = lockAspect ? prev.pixelWidth : prev.pixelHeight;
              return {
                ...prev,
                lockAspect,
                pixelHeight,
                offsetX: Math.min(prev.offsetX, Math.max(0, prev.pixelWidth - 1)),
                offsetY: Math.min(prev.offsetY, Math.max(0, pixelHeight - 1)),
              };
            })}
            infoKey="pixelsize"
            isInfoOpen={activeInfos.has('pixelsize')}
            onInfoToggle={() => toggleInfo('pixelsize')}
            infoContent={
              <ExpandableInfoBox isOpen={activeInfos.has('pixelsize')}>
                Set the width and height of each pixel block in pixels. Lock aspect ratio to maintain square pixels.
              </ExpandableInfoBox>
            }
          />

          {(pixelArtConfig.pixelWidth > 1 || pixelArtConfig.pixelHeight > 1) && (
            <div className="space-y-2 mt-2">
              <DualNumberInput
                label="Offset"
                value1={pixelArtConfig.offsetX}
                value2={pixelArtConfig.offsetY}
                min1={0}
                max1={pixelArtConfig.pixelWidth - 1}
                min2={0}
                max2={pixelArtConfig.pixelHeight - 1}
                locked={pixelArtConfig.lockOffset}
                onValue1Change={(value) => setPixelArtConfig((prev) => ({
                  ...prev,
                  offsetX: value,
                  offsetY: prev.lockOffset ? value : prev.offsetY,
                }))}
                onValue2Change={(value) => setPixelArtConfig((prev) => ({
                  ...prev,
                  offsetY: value,
                }))}
                onLockToggle={() => setPixelArtConfig((prev) => {
                  const lockOffset = !prev.lockOffset;
                  return {
                    ...prev,
                    lockOffset,
                    offsetY: lockOffset ? prev.offsetX : prev.offsetY,
                  };
                })}
                infoKey="offset"
                isInfoOpen={activeInfos.has('offset')}
                onInfoToggle={() => toggleInfo('offset')}
                infoContent={
                  <ExpandableInfoBox isOpen={activeInfos.has('offset')}>
                    Fine-tune pixel grid alignment using horizontal (X) and vertical (Y) offsets. Values range from 0 to the pixel size minus 1.
                  </ExpandableInfoBox>
                }
                lockTitle="Lock offsets"
                unlockTitle="Unlock offsets"
              />
            </div>
          )}

          <label className="flex items-center gap-control text-2xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={pixelArtConfig.showGrid}
              onChange={(event) => setPixelArtConfig((prev) => ({ ...prev, showGrid: event.target.checked }))}
              className="w-3 h-3"
            />
            <span className="font-bold uppercase tracking-wide">Show Grid Overlay</span>
          </label>
        </div>
      )}
    </div>
  );
};
