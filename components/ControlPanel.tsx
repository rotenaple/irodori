import React, { useEffect, useRef, useState } from 'react';
import type { ColorGroup, DraggedItem, ImageFeature, PixelArtConfig, PixelRegion, RecolorMode, Supergroup, TintSettings } from '../types';
import { CleanupQualitySection } from './control-panel/CleanupQualitySection';
import { HoverPreview } from './control-panel/HoverPreview';
import { ColorMappingSection } from './control-panel/ColorMappingSection';
import { OutputSizeSection } from './control-panel/OutputSizeSection';
import { PixelArtSection } from './control-panel/PixelArtSection';
import { TransparencySection } from './control-panel/TransparencySection';

interface ControlPanelProps {
  upscaleFactor: number | 'NS';
  setUpscaleFactor: (v: number | 'NS') => void;
  denoiseRadius: number;
  setDenoiseRadius: (v: number) => void;
  smoothingLevels: number;
  setSmoothingLevels: (v: number) => void;
  vertexInertia: number;
  setVertexInertia: (v: number) => void;
  edgeProtection: number;
  setEdgeProtection: (v: number) => void;
  colorGroupingDistance: number;
  setColorGroupingDistance: (v: number) => void;
  alphaSmoothness: number;
  setAlphaSmoothness: (v: number) => void;
  hasTransparency: boolean;
  preserveTransparency: boolean;
  setPreserveTransparency: (v: boolean) => void;
  image: string | null;
  imageDimensions: { width: number; height: number } | null;
  onImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  colorGroups: ColorGroup[];
  regions: PixelRegion[];
  features: ImageFeature[];
  onSelectFeature: (features: ImageFeature[]) => void;
  onMoveFeature: (feature: ImageFeature, sourceGroupId: string, targetGroupId: string | 'new') => void;
  onHoverFeature: (featureId: string | null) => void;
  hoveredFeatureId: string | null;
  manualLayerIds: string[];
  selectedInGroup: Record<string, string>;
  enabledGroups: Set<string>;
  setEnabledGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  colorOverrides: Record<string, string>;
  onAddManualLayer: () => void;
  onRemoveManualLayer: (id: string) => void;
  onEditTarget: (id: string, type: 'original' | 'recolor') => void;
  onMoveColor: (colorHex: string, sourceGroupId: string, targetGroupId: string | 'new') => void;
  onMergeGroups: (sourceGroupId: string, targetGroupId: string) => void;
  onRecomputeGroups: () => void;
  setHoveredColor: (hex: string | null) => void;
  hoveredGroupId: string | null;
  setHoveredGroupId: (id: string | null) => void;
  draggedItem: DraggedItem | null;
  setDraggedItem: (item: DraggedItem | null) => void;
  totalSamples: number;
  disableScaling: boolean;
  setDisableScaling: (v: boolean) => void;
  disablePostProcessing: boolean;
  setDisablePostProcessing: (v: boolean) => void;
  disableRecoloring: boolean;
  setDisableRecoloring: (v: boolean) => void;
  recolorMode: RecolorMode;
  setRecolorMode: (v: RecolorMode) => void;
  isSvg: boolean;
  mobileViewTarget: { id: string; type: 'group' | 'color' } | null;
  onMobileViewToggle: (id: string, type: 'group' | 'color') => void;
  pixelArtConfig: PixelArtConfig;
  setPixelArtConfig: (v: PixelArtConfig | ((prev: PixelArtConfig) => PixelArtConfig)) => void;
  tintOverrides: Record<string, TintSettings>;
  setTintModalGroupId: (id: string | null) => void;
  supergroups: Supergroup[];
  setSupergroups: React.Dispatch<React.SetStateAction<Supergroup[]>>;
  activeTab?: 'original' | 'processed';
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  upscaleFactor, setUpscaleFactor, denoiseRadius, setDenoiseRadius, smoothingLevels, setSmoothingLevels,
  vertexInertia, setVertexInertia, edgeProtection, setEdgeProtection, colorGroupingDistance, setColorGroupingDistance,
  alphaSmoothness, setAlphaSmoothness, hasTransparency, preserveTransparency, setPreserveTransparency,
  image, onImageUpload, imageDimensions,
  colorGroups, regions, features, onSelectFeature, onMoveFeature, onHoverFeature, hoveredFeatureId, manualLayerIds, selectedInGroup, enabledGroups, setEnabledGroups, colorOverrides,
  onAddManualLayer, onRemoveManualLayer, onEditTarget, onMoveColor, onMergeGroups, onRecomputeGroups,
  setHoveredColor, hoveredGroupId, setHoveredGroupId, draggedItem, setDraggedItem, totalSamples,
  disableScaling, setDisableScaling, disablePostProcessing, setDisablePostProcessing,
  disableRecoloring, setDisableRecoloring,
  recolorMode, setRecolorMode, isSvg, mobileViewTarget, onMobileViewToggle,
  pixelArtConfig, setPixelArtConfig, tintOverrides, setTintModalGroupId,
  supergroups, setSupergroups, activeTab = 'original',
}) => {
  const [activeInfos, setActiveInfos] = useState<Set<string>>(new Set());
  // On phones the fine-tuning sliders are the bulk of the scroll. Keep them
  // collapsed until asked for; desktop always shows them.
  const [showFineTuning, setShowFineTuning] = useState(false);
  const [subcolorLimit, setSubcolorLimit] = useState(16);
  const panelRef = useRef<HTMLDivElement>(null);

  const toggleInfo = (key: string) => {
    setActiveInfos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  useEffect(() => {
    if (isSvg) {
      setDisablePostProcessing(true);
      setDisableScaling(true);
    } else if (image) {
      setDisablePostProcessing(false);
      setDisableScaling(false);
    }
  }, [image, isSvg, setDisablePostProcessing, setDisableScaling]);

  useEffect(() => {
    if (!panelRef.current) return;
    const calculateLimit = () => {
      if (!panelRef.current) return;
      const availableWidth = panelRef.current.clientWidth - 50;
      const itemsPerRow = Math.floor(availableWidth / 14);
      // One row of swatches by default; "See All" expands the rest.
      setSubcolorLimit(Math.max(12, itemsPerRow));
    };
    calculateLimit();
    const observer = new ResizeObserver(calculateLimit);
    observer.observe(panelRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={panelRef} className="flex flex-col gap-panel pb-0">
      <div className="border-b border-ink/10 pb-3">
        <label className={`flex flex-col items-center justify-center w-full h-14 border-2 border-dashed rounded-xl cursor-pointer transition-all group relative overflow-hidden ${image ? 'border-ink/10 bg-white hover:border-ink/30' : 'border-accent/30 bg-accent/5 hover:bg-accent/10 hover:border-accent/50'}`}>
          <div className="flex flex-row items-center gap-3 z-10">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${image ? 'bg-ink/5 text-ink/40 group-hover:bg-ink/10' : 'bg-accent/10 text-accent group-hover:bg-accent/20'}`}>
              <i className={`fa-solid ${image ? 'fa-arrow-rotate-right' : 'fa-upload'} text-sm`}></i>
            </div>
            <span className={`text-ui-xs font-bold uppercase tracking-widest transition-colors ${image ? 'text-ink/40 group-hover:text-ink/60' : 'text-accent group-hover:text-accent/80'}`}>
              {image ? 'Replace Flag' : 'Upload Flag'}
            </span>
          </div>
          <input type="file" className="hidden" accept="image/*" onChange={onImageUpload} data-testid="image-upload" />
        </label>
      </div>

      <OutputSizeSection
        upscaleFactor={upscaleFactor}
        setUpscaleFactor={setUpscaleFactor}
        disableScaling={disableScaling}
        isSvg={isSvg}
        pixelArtConfig={pixelArtConfig}
        activeInfos={activeInfos}
        toggleInfo={toggleInfo}
      />

      <button
        data-testid="fine-tuning-toggle"
        onClick={() => setShowFineTuning((value) => !value)}
        className="md:hidden flex items-center justify-between w-full px-3 py-2 rounded-lg border border-ink/10 bg-white text-2xs font-bold uppercase tracking-widest text-ink"
        aria-expanded={showFineTuning}
      >
        <span><i className="fa-solid fa-sliders mr-2"></i>Fine tuning</span>
        <i className={`fa-solid fa-chevron-${showFineTuning ? 'up' : 'down'}`}></i>
      </button>
      <div className={showFineTuning ? 'flex flex-col gap-panel' : 'hidden md:flex md:flex-col md:gap-panel'}>
      <CleanupQualitySection
        denoiseRadius={denoiseRadius}
        setDenoiseRadius={setDenoiseRadius}
        edgeProtection={edgeProtection}
        setEdgeProtection={setEdgeProtection}
        vertexInertia={vertexInertia}
        setVertexInertia={setVertexInertia}
        smoothingLevels={smoothingLevels}
        setSmoothingLevels={setSmoothingLevels}
        disablePostProcessing={disablePostProcessing}
        setDisablePostProcessing={setDisablePostProcessing}
        isSvg={isSvg}
        pixelArtConfig={pixelArtConfig}
        activeInfos={activeInfos}
        toggleInfo={toggleInfo}
      />

      <TransparencySection
        image={image}
        hasTransparency={hasTransparency}
        isSvg={isSvg}
        preserveTransparency={preserveTransparency}
        setPreserveTransparency={setPreserveTransparency}
        alphaSmoothness={alphaSmoothness}
        setAlphaSmoothness={setAlphaSmoothness}
        activeInfos={activeInfos}
        toggleInfo={toggleInfo}
      />

      <PixelArtSection
        image={image}
        isSvg={isSvg}
        pixelArtConfig={pixelArtConfig}
        setPixelArtConfig={setPixelArtConfig}
        colorGroupingDistance={colorGroupingDistance}
        setColorGroupingDistance={setColorGroupingDistance}
        imageDimensions={imageDimensions}
        activeInfos={activeInfos}
        toggleInfo={toggleInfo}
      />

      </div>

      <HoverPreview
        image={image}
        hoveredGroupId={hoveredGroupId}
        hoveredFeatureId={hoveredFeatureId}
        colorGroups={colorGroups}
        features={features}
        regions={regions}
      />

      <ColorMappingSection
        image={image}
        colorGroups={colorGroups}
        regions={regions}
        features={features}
        onMoveFeature={onMoveFeature}
        onSelectFeature={onSelectFeature}
        onHoverFeature={onHoverFeature}
        manualLayerIds={manualLayerIds}
        selectedInGroup={selectedInGroup}
        enabledGroups={enabledGroups}
        setEnabledGroups={setEnabledGroups}
        colorOverrides={colorOverrides}
        tintOverrides={tintOverrides}
        supergroups={supergroups}
        setSupergroups={setSupergroups}
        colorGroupingDistance={colorGroupingDistance}
        setColorGroupingDistance={setColorGroupingDistance}
        disableRecoloring={disableRecoloring}
        setDisableRecoloring={setDisableRecoloring}
        recolorMode={recolorMode}
        setRecolorMode={setRecolorMode}
        onRecomputeGroups={onRecomputeGroups}
        onAddManualLayer={onAddManualLayer}
        onRemoveManualLayer={onRemoveManualLayer}
        onEditTarget={onEditTarget}
        onMoveColor={onMoveColor}
        onMergeGroups={onMergeGroups}
        setHoveredColor={setHoveredColor}
        hoveredGroupId={hoveredGroupId}
        setHoveredGroupId={setHoveredGroupId}
        draggedItem={draggedItem}
        setDraggedItem={setDraggedItem}
        totalSamples={totalSamples}
        mobileViewTarget={mobileViewTarget}
        onMobileViewToggle={onMobileViewToggle}
        setTintModalGroupId={setTintModalGroupId}
        activeTab={activeTab}
        activeInfos={activeInfos}
        toggleInfo={toggleInfo}
        subcolorLimit={subcolorLimit}
      />
    </div>
  );
};
