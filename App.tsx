import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ColorInstance, PixelArtConfig, ProcessingState, RecolorMode, TintSettings, Supergroup } from './types';
import {
  hexToHsl,
  calculateGroupBaseHue,
  applyTintToHex,
  type ExtractionResult,
} from './utils/colorUtils';
import {
  mergeGroups as mergeGroupsOp,
  moveColorToGroup as moveColorToGroupOp,
  recomputeGroups as recomputeGroupsOp,
  removeManualLayer as removeManualLayerOp,
  createEmptyGroupState,
} from './utils/groupOperations';
import { buildEffectiveTints, buildPalette } from './utils/paletteBuilder';
import { buildRecolorPlan } from './utils/recolorPlan';
import { recolorSvg } from './utils/svgRecolor';
import { extractSvgColors } from './utils/svgColorExtraction';
import { JobGuard } from './utils/jobGuard';
import { formatSize } from './utils/formatUtils';
import { useGroupHistory } from './hooks/useGroupHistory';
import { useGroupingDistance } from './hooks/useGroupingDistance';
import { Header } from './components/Header';
import { ControlPanel } from './components/ControlPanel';
import { ImageWorkspace } from './components/ImageWorkspace';
import { ColorPickerModal } from './components/ColorPickerModal';
import { TintModal } from './components/TintModal';

const App: React.FC = () => {
  const {
    state: groupState,
    commit: commitGroupState,
    reset: resetGroupState,
    undo: undoGroupEdit,
    redo: redoGroupEdit,
    canUndo,
    canRedo,
  } = useGroupHistory(createEmptyGroupState());
  const {
    colorGroups,
    manualLayerIds,
    selectedInGroup,
    enabledGroups,
    colorOverrides,
    tintOverrides,
    supergroups,
  } = groupState;

  const [image, setImage] = useState<string | null>(null);
  const [originalFileName, setOriginalFileName] = useState<string>('image');
  const [isSvg, setIsSvg] = useState<boolean>(false);
  const [svgContent, setSvgContent] = useState<string | null>(null);

  const [smoothingLevels, setSmoothingLevels] = useState<number>(50);
  const [upscaleFactor, setUpscaleFactor] = useState<number | 'NS'>('NS');
  const [denoiseRadius, setDenoiseRadius] = useState<number>(0);
  const [edgeProtection, setEdgeProtection] = useState<number>(50);
  const [vertexInertia, setVertexInertia] = useState<number>(100);
  const [disableRecoloring, setDisableRecoloring] = useState<boolean>(false);
  const [recolorMode, setRecolorMode] = useState<RecolorMode>('palette');
  const [preserveShading, setPreserveShading] = useState<boolean>(true);
  const [disablePostProcessing, setDisablePostProcessing] = useState<boolean>(false);
  const [disableScaling, setDisableScaling] = useState<boolean>(false);
  const [alphaSmoothness, setAlphaSmoothness] = useState<number>(0);
  const [hasTransparency, setHasTransparency] = useState<boolean>(false);
  const [preserveTransparency, setPreserveTransparency] = useState<boolean>(true);
  const [imageDimensions, setImageDimensions] = useState<{ width: number, height: number } | null>(null);

  // Pixel Art Mode State
  const [pixelArtConfig, setPixelArtConfig] = useState<PixelArtConfig>({
    enabled: false,
    pixelWidth: 8,
    pixelHeight: 8,
    lockAspect: true,
    showGrid: true,
    offsetX: 0,
    offsetY: 0,
    lockOffset: true
  });

  const [processingState, setProcessingState] = useState<ProcessingState>('idle');
  const [processingProgress, setProcessingProgress] = useState(0);
  const [processedImage, setProcessedImage] = useState<string | null>(null);
  const [processedBlob, setProcessedBlob] = useState<Blob | null>(null);
  const [activeTab, setActiveTab] = useState<'original' | 'processed'>('original');
  const [originalSize, setOriginalSize] = useState<number>(0);
  const [processedSize, setProcessedSize] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [compressionWarning, setCompressionWarning] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<{ id: string, type: 'original' | 'recolor' } | null>(null);
  const [tintModalGroupId, setTintModalGroupId] = useState<string | null>(null);
  const [hoveredColor, setHoveredColor] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);

  // NEW: State for Mobile View Selection
  const [mobileViewTarget, setMobileViewTarget] = useState<{ id: string, type: 'group' | 'color' } | null>(null);

  const [fullColorList, setFullColorList] = useState<ColorInstance[]>([]);
  const [totalSamples, setTotalSamples] = useState<number>(0);
  const [draggedItem, setDraggedItem] = useState<{ type: 'color' | 'group', colorHex?: string, groupId: string } | null>(null);

  const {
    distance: colorGroupingDistance,
    distanceRef: groupingDistanceRef,
    change: handleGroupingDistanceChange,
    setImmediately: setGroupingDistanceImmediately,
  } = useGroupingDistance({ fullColorList, totalSamples, commitGroupState });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceImageRef = useRef<HTMLImageElement>(null);
  const processedUrlRef = useRef<string | null>(null);
  const jobGuardRef = useRef<JobGuard>(new JobGuard());
  const analysisWorkerRef = useRef<Worker | null>(null);
  const analysisJobRef = useRef<JobGuard>(new JobGuard());

  const applyColorExtraction = useCallback((
    extraction: Pick<ExtractionResult, 'groups' | 'allGroups' | 'totalSamples'>,
    width: number,
    height: number
  ) => {
    const allFoundColors: ColorInstance[] = [];
    extraction.allGroups.forEach((group) => allFoundColors.push(...group.members));
    setFullColorList(allFoundColors);
    setTotalSamples(extraction.totalSamples);

    const THRESHOLD_PERCENT = 0.0025;
    const pixelThreshold = extraction.totalSamples * THRESHOLD_PERCENT;
    const significantGroups = extraction.groups
      .filter((group) => group.totalCount >= pixelThreshold)
      .slice(0, 10)
      .map((group) => ({
        ...group,
        representativeHex: group.members[0].hex,
        baseHue: calculateGroupBaseHue(group.members),
      }));

    const initialSelections: Record<string, string> = {};
    const initialEnabled = new Set<string>();
    significantGroups.forEach((group) => {
      initialSelections[group.id] = group.representativeHex!;
      initialEnabled.add(group.id);
    });

    resetGroupState({
      colorGroups: significantGroups,
      manualLayerIds: [],
      selectedInGroup: initialSelections,
      enabledGroups: initialEnabled,
      colorOverrides: {},
      tintOverrides: {},
      supergroups: [],
    });

    const shorterDim = Math.min(width, height);
    const estimatedPixelSize = Math.max(1, Math.round(shorterDim / 60));
    setPixelArtConfig((prev) => ({
      ...prev,
      pixelWidth: estimatedPixelSize,
      pixelHeight: estimatedPixelSize,
    }));
  }, [resetGroupState]);

  const createAnalysisWorker = useCallback(() => {
    analysisWorkerRef.current?.terminate();
    const worker = new Worker(new URL('./imageAnalysis.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<import('./types').AnalysisWorkerResponse>) => {
      const response = event.data;
      if (!analysisJobRef.current.isCurrent(response.jobId)) return;

      if (response.type === 'complete' && response.result) {
        setHasTransparency(response.result.hasTransparency);
        if (response.result.includedColors) {
          applyColorExtraction(
            response.result,
            response.result.width,
            response.result.height
          );
        }
      } else if (response.type === 'error') {
        analysisJobRef.current.cancel();
        setErrorMessage(`Could not analyze the image: ${response.error ?? 'unknown error'}`);
      }
    };
    worker.onerror = () => {
      if (analysisJobRef.current.activeJobId === null) return;
      analysisJobRef.current.cancel();
      setErrorMessage('The image analysis worker stopped unexpectedly.');
    };
    analysisWorkerRef.current = worker;
  }, [applyColorExtraction]);

  useEffect(() => {
    const guard = analysisJobRef.current;
    createAnalysisWorker();
    return () => {
      guard.cancel();
      analysisWorkerRef.current?.terminate();
    };
  }, [createAnalysisWorker]);

  const applyProcessedResult = useCallback((blob: Blob) => {
    if (processedUrlRef.current) {
      URL.revokeObjectURL(processedUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    processedUrlRef.current = url;
    setProcessedSize(blob.size);
    setProcessedBlob(blob);
    setProcessedImage(url);
    setProcessingState('completed');
    setProcessingProgress(1);
    setActiveTab('processed');
  }, []);

  useEffect(() => {
    return () => {
      if (processedUrlRef.current) {
        URL.revokeObjectURL(processedUrlRef.current);
        processedUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleHistoryShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (editTarget || tintModalGroupId) return;

      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoGroupEdit();
        else undoGroupEdit();
      } else if (key === 'y') {
        event.preventDefault();
        redoGroupEdit();
      }
    };

    window.addEventListener('keydown', handleHistoryShortcut);
    return () => window.removeEventListener('keydown', handleHistoryShortcut);
  }, [undoGroupEdit, redoGroupEdit, editTarget, tintModalGroupId]);

  // NEW: Logic for handling the View Button on mobile
  const handleMobileView = (id: string, type: 'group' | 'color') => {
    setMobileViewTarget(prev => {
      if (type === 'color') return { id, type };
      if (type === 'group') {
        if (prev?.id === id && prev.type === 'group') return null; // Toggle off
        return { id, type };
      }
      return { id, type };
    });
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (processingState === 'processing' || jobGuardRef.current.activeJobId !== null) {
        cancelProcessing();
      }
      if (processedUrlRef.current) {
        URL.revokeObjectURL(processedUrlRef.current);
        processedUrlRef.current = null;
      }
      setErrorMessage(null);
      setCompressionWarning(null);
      setProcessingProgress(0);
      setOriginalFileName(file.name);
      setOriginalSize(file.size);
      const isFileSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
      setIsSvg(isFileSvg);

      if (isFileSvg) {
        const textReader = new FileReader();
        textReader.onload = (event) => setSvgContent(event.target?.result as string);
        textReader.readAsText(file);
        setDisableScaling(true);
        setDisablePostProcessing(true);
        setGroupingDistanceImmediately(15); // SVG uses tighter grouping
      } else {
        setSvgContent(null);
        setGroupingDistanceImmediately(45); // Raster images use looser grouping
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        setImage(event.target?.result as string);
        setProcessedImage(null);
        setProcessedBlob(null);
        setProcessingState('idle');
        resetGroupState(createEmptyGroupState());
        setActiveTab('original');
        setMobileViewTarget(null);
      };
      reader.readAsDataURL(file);
    }
  };

  useEffect(() => {
    if (!image || !sourceImageRef.current) return;

    let cancelled = false;
    analysisJobRef.current.cancel();
    setHasTransparency(false);

    const img = new Image();
    img.src = image;
    img.onload = () => {
      if (cancelled) return;
      setImageDimensions({ width: img.width, height: img.height });
      let drawWidth = img.width;
      let drawHeight = img.height;

      if (isSvg && (drawWidth === 0 || drawHeight === 0 || drawWidth < 100)) {
        const aspect = img.naturalWidth / img.naturalHeight || 1;
        drawWidth = 2000;
        drawHeight = 2000 / aspect;
      }

      if (canvasRef.current) {
        canvasRef.current.width = drawWidth;
        canvasRef.current.height = drawHeight;
        const mainCtx = canvasRef.current.getContext('2d');
        if (mainCtx) mainCtx.drawImage(img, 0, 0, drawWidth, drawHeight);
      }

      if (isSvg && !svgContent) return;

      const jobId = analysisJobRef.current.start();

      // SVG paint extraction is cheap DOM work; transparency still comes from
      // the worker so the full rasterized alpha scan stays off the main thread.
      if (isSvg) {
        const svgResult = extractSvgColors(svgContent!, groupingDistanceRef.current);
        applyColorExtraction(svgResult, drawWidth, drawHeight);
      }

      const worker = analysisWorkerRef.current;
      if (!worker) return;

      createImageBitmap(img)
        .then((bitmap) => {
          if (cancelled || !analysisJobRef.current.isCurrent(jobId)) {
            bitmap.close();
            return;
          }
          worker.postMessage({
            type: 'analyze',
            jobId,
            imageBitmap: bitmap,
            distanceThreshold: groupingDistanceRef.current,
            extractColors: !isSvg,
          }, [bitmap]);
        })
        .catch((err) => {
          if (!analysisJobRef.current.isCurrent(jobId)) return;
          setErrorMessage(
            `Could not analyze the source image: ${err instanceof Error ? err.message : String(err)}`
          );
        });
    };

    return () => {
      cancelled = true;
    };
  }, [image, isSvg, svgContent, applyColorExtraction, groupingDistanceRef]);

  const setEnabledGroups = useCallback((value: React.SetStateAction<Set<string>>) => {
    commitGroupState((prev) => ({
      ...prev,
      enabledGroups: typeof value === 'function' ? value(prev.enabledGroups) : value,
    }));
  }, [commitGroupState]);

  const setSupergroups = useCallback((value: React.SetStateAction<Supergroup[]>) => {
    commitGroupState((prev) => ({
      ...prev,
      supergroups: typeof value === 'function' ? value(prev.supergroups) : value,
    }));
  }, [commitGroupState]);

  const moveColorToGroup = (
    colorHex: string,
    sourceGroupId: string,
    targetGroupId: string | 'new'
  ) => {
    commitGroupState((prev) => moveColorToGroupOp(prev, colorHex, sourceGroupId, targetGroupId));
  };

  const mergeGroups = (sourceGroupId: string, targetGroupId: string) => {
    commitGroupState((prev) => mergeGroupsOp(prev, sourceGroupId, targetGroupId));
  };

  const recomputeGroups = () => {
    commitGroupState((prev) => recomputeGroupsOp(prev, fullColorList));
  };

  const palette = useMemo(
    () => buildPalette({
      enabledGroups,
      selectedInGroup,
      colorOverrides,
      tintOverrides,
      colorGroups,
      supergroups,
      preserveShading,
      mode: recolorMode,
    }),
    [enabledGroups, selectedInGroup, colorOverrides, tintOverrides, colorGroups, supergroups, preserveShading, recolorMode]
  );

  const workerRef = useRef<Worker | null>(null);

  const createWorker = useCallback(() => {
    workerRef.current?.terminate();
    const worker = new Worker(new URL('./imageProcessor.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<import('./types').WorkerResponse>) => {
      const response = event.data;

      // Ignore results/progress from a job the user has already replaced or
      // cancelled. This prevents an old image from overwriting a newer one.
      if (!jobGuardRef.current.isCurrent(response.jobId)) return;

      if (response.type === 'progress') {
        setProcessingProgress(response.progress ?? 0);
        return;
      }

      if (response.result) {
        if (response.compression && !response.compression.targetMet) {
          const target = response.compression.targetBytes;
          setCompressionWarning(
            target
              ? `Output is ${formatSize(response.compression.sizeBytes)}; the ${formatSize(target)} target could not be met.`
              : `Output is ${formatSize(response.compression.sizeBytes)}; the size target could not be met.`
          );
        } else {
          setCompressionWarning(null);
        }
        setProcessingProgress(1);
        applyProcessedResult(response.result);
      } else if (response.error) {
        jobGuardRef.current.cancel();
        setProcessingState('idle');
        setProcessingProgress(0);
        setErrorMessage(`Error processing image: ${response.error}`);
      }
    };
    worker.onerror = () => {
      if (jobGuardRef.current.activeJobId === null) return;
      jobGuardRef.current.cancel();
      setProcessingState('idle');
      setProcessingProgress(0);
      setErrorMessage('The image worker stopped unexpectedly. Try again.');
    };
    workerRef.current = worker;
  }, [applyProcessedResult]);

  useEffect(() => {
    const jobGuard = jobGuardRef.current;
    createWorker();
    return () => {
      jobGuard.cancel();
      workerRef.current?.terminate();
    };
  }, [createWorker]);

  const cancelProcessing = useCallback(() => {
    jobGuardRef.current.cancel();
    setProcessingState('idle');
    setProcessingProgress(0);
    setCompressionWarning(null);
    createWorker();
  }, [createWorker]);

  const processImage = async () => {
    if (!image || (!disableRecoloring && palette.length === 0) || !sourceImageRef.current || !workerRef.current) return;
    const jobId = jobGuardRef.current.start();
    setErrorMessage(null);
    setCompressionWarning(null);
    setProcessingState('processing');
    setProcessingProgress(0.02);
    await new Promise(resolve => setTimeout(resolve, 50));

    // The user may have cancelled or started another job while we yielded.
    if (!jobGuardRef.current.isCurrent(jobId)) return;

    // Exactly one recolour method applies to the whole image. In tint mode
    // groups without an explicit tint get an identity tint so they are not
    // silently consolidated to their representative colour.
    const activeTints = recolorMode === 'tint'
      ? buildEffectiveTints({ enabledGroups, selectedInGroup, tintOverrides, colorGroups, supergroups })
      : {};

    if (isSvg && svgContent) {
      try {
        setProcessingProgress(0.5);
        const plan = disableRecoloring
          ? new Map()
          : buildRecolorPlan(palette, colorGroups, activeTints);
        const recoloredSvgContent = recolorSvg(svgContent, plan, { sanitize: true });
        const blob = new Blob([recoloredSvgContent], { type: 'image/svg+xml' });
        setCompressionWarning(null);
        applyProcessedResult(blob);
      } catch (err) {
        jobGuardRef.current.cancel();
        setProcessingState('idle');
        setProcessingProgress(0);
        setErrorMessage(`Error processing SVG: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    const img = sourceImageRef.current;
    try {
      const imageBitmap = await createImageBitmap(img);

      workerRef.current.postMessage({
        type: 'process',
        jobId,
        imageBitmap,
        parameters: {
          upscaleFactor,
          denoiseRadius,
          edgeProtection,
          disablePostProcessing,
          disableRecoloring,
          disableScaling,
          palette,
          colorGroups,
          disabledGroups: colorGroups
            .filter((group) => !enabledGroups.has(group.id))
            .map((group) => group.id),
          smoothingLevels,
          vertexInertia,
          alphaSmoothness,
          preserveTransparency,
          hasTransparency,
          pixelArtConfig,
          recolorMode,
          tintOverrides: activeTints
        }
      }, [imageBitmap]);
    } catch (err) {
      jobGuardRef.current.cancel();
      setProcessingState('idle');
      setProcessingProgress(0);
      setErrorMessage(`Could not read the source image: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const addManualLayer = (hex: string = '#ffffff') => {
    const id = `manual-${typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2, 11)}`;
    commitGroupState((prev) => ({
      ...prev,
      manualLayerIds: [...prev.manualLayerIds, id],
      selectedInGroup: { ...prev.selectedInGroup, [id]: hex },
      enabledGroups: new Set(prev.enabledGroups).add(id),
    }));
  };

  const removeManualLayer = (id: string) => {
    commitGroupState((prev) => removeManualLayerOp(prev, id));
  };

  const downloadImage = () => {
    if (processedBlob) {
      const link = document.createElement('a');
      link.href = processedImage!;
      const dotIndex = originalFileName.lastIndexOf('.');
      const baseName = dotIndex !== -1 ? originalFileName.substring(0, dotIndex) : originalFileName;

      // Determine file extension based on blob type
      if (processedBlob.type === 'image/svg+xml') {
        link.download = `${baseName}-irodori.svg`;
      } else if (processedBlob.type === 'image/jpeg') {
        link.download = `${baseName}-irodori.jpg`;
      } else if (processedBlob.type === 'image/gif') {
        link.download = `${baseName}-irodori.gif`;
      } else {
        link.download = `${baseName}-irodori.png`;
      }

      link.click();
    }
  };

  const getTintForGroup = (id: string): TintSettings | undefined =>
    tintOverrides[id] ?? supergroups.find((sg) => sg.tint && sg.memberGroupIds.includes(id))?.tint;

  const getEffectiveTargetHex = (id: string): string | undefined => {
    // Only the active method contributes to the shown target.
    if (recolorMode === 'palette') return colorOverrides[id];

    const tint = getTintForGroup(id);
    if (!tint) return undefined;

    const group = colorGroups.find((g) => g.id === id);
    const baseHex = selectedInGroup[id] || group?.representativeHex || '#ffffff';
    const baseHue = group?.baseHue ?? hexToHsl(baseHex)?.h ?? 0;
    return applyTintToHex(baseHex, baseHue, tint);
  };

  const effectiveHoveredGroupId = mobileViewTarget?.type === 'group' ? mobileViewTarget.id : hoveredGroupId;
  const effectiveHoveredColor = mobileViewTarget?.type === 'color' ? mobileViewTarget.id : hoveredColor;

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden">
      <Header />
      <main className="flex-1 w-full max-w-[1600px] mx-auto flex flex-col md:flex-row min-h-0 overflow-y-auto md:overflow-hidden">
        <aside className="w-full md:w-96 lg:w-[420px] px-0 md:pl-10 flex-none md:h-full border-r border-ink/5 bg-white flex flex-col relative z-10">
          <div className="px-4 md:px-6 py-4 overflow-y-auto md:overflow-y-auto custom-scrollbar flex-1 min-h-[400px] md:min-h-0">
            {/* Configurations Heading Removed */}
            <ControlPanel
              upscaleFactor={upscaleFactor} setUpscaleFactor={setUpscaleFactor}
              denoiseRadius={denoiseRadius} setDenoiseRadius={setDenoiseRadius}
              smoothingLevels={smoothingLevels} setSmoothingLevels={setSmoothingLevels}
              edgeProtection={edgeProtection} setEdgeProtection={setEdgeProtection}
              vertexInertia={vertexInertia} setVertexInertia={setVertexInertia}
              colorGroupingDistance={colorGroupingDistance} setColorGroupingDistance={handleGroupingDistanceChange}
              alphaSmoothness={alphaSmoothness} setAlphaSmoothness={setAlphaSmoothness}
              hasTransparency={hasTransparency}
              preserveTransparency={preserveTransparency}
              setPreserveTransparency={setPreserveTransparency}
              image={image} onImageUpload={handleImageUpload}
              imageDimensions={imageDimensions}
              colorGroups={colorGroups} manualLayerIds={manualLayerIds}
              selectedInGroup={selectedInGroup} enabledGroups={enabledGroups} setEnabledGroups={setEnabledGroups}
              colorOverrides={colorOverrides}
              onAddManualLayer={() => addManualLayer()}
              onRemoveManualLayer={removeManualLayer}
              onEditTarget={(id, type) => setEditTarget({ id, type })}
              onMoveColor={moveColorToGroup}
              onMergeGroups={mergeGroups}
              onRecomputeGroups={recomputeGroups}
              setHoveredColor={setHoveredColor}
              hoveredGroupId={hoveredGroupId}
              setHoveredGroupId={setHoveredGroupId}
              draggedItem={draggedItem}
              setDraggedItem={setDraggedItem}
              totalSamples={totalSamples}
              disableScaling={disableScaling}
              setDisableScaling={setDisableScaling}
              disablePostProcessing={disablePostProcessing}
              setDisablePostProcessing={setDisablePostProcessing}
              disableRecoloring={disableRecoloring}
              setDisableRecoloring={setDisableRecoloring}
              preserveShading={preserveShading}
              setPreserveShading={setPreserveShading}
              recolorMode={recolorMode}
              setRecolorMode={setRecolorMode}
              isSvg={isSvg}
              mobileViewTarget={mobileViewTarget}
              onMobileViewToggle={handleMobileView}
              pixelArtConfig={pixelArtConfig}
              setPixelArtConfig={setPixelArtConfig}
              tintOverrides={tintOverrides}
              setTintModalGroupId={setTintModalGroupId}
              supergroups={supergroups}
              setSupergroups={setSupergroups}
              activeTab={activeTab}
            />
          </div>
          <div className="px-4 md:px-6 py-4 z-20">
            <div className="flex flex-row gap-control mb-2">
              <button
                onClick={undoGroupEdit}
                disabled={!canUndo}
                data-testid="undo-button"
                title="Undo palette edit (Ctrl/Cmd+Z)"
                className="flex-1 bg-white text-ink border border-ink/15 rounded-xl py-2 font-bold uppercase tracking-widest text-2xs shadow-sm transition-all hover:bg-slate-50 disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center gap-control"
              >
                <i className="fa-solid fa-rotate-left"></i> Undo
              </button>
              <button
                onClick={redoGroupEdit}
                disabled={!canRedo}
                data-testid="redo-button"
                title="Redo palette edit (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y)"
                className="flex-1 bg-white text-ink border border-ink/15 rounded-xl py-2 font-bold uppercase tracking-widest text-2xs shadow-sm transition-all hover:bg-slate-50 disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center gap-control"
              >
                <i className="fa-solid fa-rotate-right"></i> Redo
              </button>
            </div>
            <div className="flex flex-row gap-control items-stretch">
              {processingState === 'processing' ? (
                <div className="flex-1 flex flex-col gap-control">
                  <div className="flex items-center justify-between text-2xs font-bold uppercase tracking-widest text-accent">
                    <span className="flex items-center gap-control">
                      <i className="fa-solid fa-circle-notch fa-spin"></i> Processing
                    </span>
                    <span>{Math.round(processingProgress * 100)}%</span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
                    data-testid="processing-progress"
                    role="progressbar"
                    aria-label="Processing progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(processingProgress * 100)}
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-200"
                      style={{ width: `${Math.max(2, processingProgress * 100)}%` }}
                    />
                  </div>
                  <button
                    onClick={cancelProcessing}
                    data-testid="cancel-processing"
                    className="w-full bg-white text-ink border border-ink/15 rounded-xl py-2.5 font-bold uppercase tracking-widest text-ui-xs shadow-sm active:scale-[0.98] transition-all hover:bg-slate-50 flex items-center justify-center gap-control"
                  >
                    <i className="fa-solid fa-xmark"></i> Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={processImage}
                  disabled={!image || (!disableRecoloring && palette.length === 0)}
                  data-testid="apply-button"
                  className="flex-1 bg-ink text-white rounded-xl py-3 font-bold uppercase tracking-widest text-ui-sm shadow-lg active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none hover:bg-black flex items-center justify-center gap-control"
                >
                  <i className="fa-solid fa-wand-magic-sparkles"></i> Apply
                </button>
              )}
              {processedImage && processingState !== 'processing' && (
                <button onClick={downloadImage} data-testid="download-button" className="flex-1 bg-accent text-white rounded-xl py-3 font-bold uppercase tracking-widest text-ui-sm shadow-lg active:scale-[0.98] transition-all hover:bg-accent-hover flex items-center justify-center gap-control">
                  <i className="fa-solid fa-download"></i> Download
                </button>
              )}
            </div>
          </div>
        </aside>
        <section className="flex-1 md:h-full pt-1 pb-10 px-4 md:pt-2 md:pb-2 md:pr-16 md:pl-6 flex flex-col bg-canvas min-w-0 border-l border-ink/5 min-h-[200px] md:min-h-0">
          <div className="flex-1 min-h-0">
            <ImageWorkspace
              image={image} processedImage={processedImage}
              activeTab={activeTab} setActiveTab={setActiveTab}
              originalSize={originalSize} processedSize={processedSize}
              canvasRef={canvasRef}
              onAddFromMagnifier={addManualLayer}
              hoveredColor={effectiveHoveredColor}
              hoveredGroupId={effectiveHoveredGroupId}
              colorGroups={colorGroups}
              isSvg={isSvg}
              mobileViewTarget={mobileViewTarget}
              onClearMobileView={() => setMobileViewTarget(null)}
              pixelArtConfig={pixelArtConfig}
            />
          </div>
        </section>
      </main>
      {editTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm"
          onClick={() => setEditTarget(null)}
        >
          <ColorPickerModal
            title={editTarget.type === 'original' ? 'Source' : 'Target'}
            mode={editTarget.type === 'original' && !manualLayerIds.includes(editTarget.id) ? 'sampled' : 'spectrum'}
            currentHex={
              editTarget.type === 'original'
                ? (selectedInGroup[editTarget.id] || '#ffffff')
                : (getEffectiveTargetHex(editTarget.id) || selectedInGroup[editTarget.id] || '#ffffff')
            }
            suggestions={colorGroups.find(g => g.id === editTarget.id)?.members || []}
            showNoneOption={editTarget.type === 'recolor'}
            onChange={(hex) => {
              if (editTarget.type === 'original') {
                commitGroupState((prev) => ({
                  ...prev,
                  selectedInGroup: { ...prev.selectedInGroup, [editTarget.id]: hex },
                }));
              } else {
                commitGroupState((prev) => {
                  const next = { ...prev.colorOverrides };
                  if (hex === '') delete next[editTarget.id];
                  else next[editTarget.id] = hex;
                  return { ...prev, colorOverrides: next };
                });
              }
            }}
            onClose={() => setEditTarget(null)}
          />
        </div>
      )}
      {tintModalGroupId && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm"
          onClick={() => setTintModalGroupId(null)}
        >
          {(() => {
            const supergroup = supergroups.find(sg => sg.id === tintModalGroupId);
            if (supergroup) {
              // Collect representative colors from all member groups for preview
              const members = supergroup.memberGroupIds.map(gid => {
                 const group = colorGroups.find(g => g.id === gid);
                 if (!group) return null;
                 // Use the current canonical color (including manual overrides)
                 const hex = selectedInGroup[gid] || group.representativeHex || group.members[0]?.hex || '#000000';
                 return { hex, count: group.totalCount } as ColorInstance;
              }).filter((m): m is ColorInstance => m !== null);
              const memberBaseHues: Record<string, number> = {};
              supergroup.memberGroupIds.forEach(gid => {
                const group = colorGroups.find(g => g.id === gid);
                if (!group) return;
                const hex = selectedInGroup[gid] || group.representativeHex || group.members[0]?.hex || '#000000';
                memberBaseHues[hex.toLowerCase()] = group.baseHue ?? hexToHsl(hex)?.h ?? 0;
              });

              return (
                <TintModal
                  groupId={tintModalGroupId}
                  baseHue={calculateGroupBaseHue(members)}
                  currentSettings={supergroup.tint}
                  colorMembers={members}
                  memberBaseHues={memberBaseHues}
                  onChange={(settings) => {
                    commitGroupState((prev) => ({
                      ...prev,
                      supergroups: prev.supergroups.map((sg) => {
                        if (sg.id !== tintModalGroupId) return sg;
                        if (settings) return { ...sg, tint: settings };
                        const { tint: _tint, ...rest } = sg;
                        return rest;
                      }),
                    }));
                  }}
                  onClose={() => setTintModalGroupId(null)}
                />
              );
            }
            return (
              <TintModal
                groupId={tintModalGroupId}
                baseHue={colorGroups.find(g => g.id === tintModalGroupId)?.baseHue ?? 0}
                currentSettings={tintOverrides[tintModalGroupId]}
                colorMembers={colorGroups.find(g => g.id === tintModalGroupId)?.members ?? []}
                onChange={(settings) => {
                  commitGroupState((prev) => {
                    const next = { ...prev.tintOverrides };
                    if (!settings) delete next[tintModalGroupId];
                    else next[tintModalGroupId] = settings;
                    return { ...prev, tintOverrides: next };
                  });
                }}
                onClose={() => setTintModalGroupId(null)}
              />
            );
          })()}
        </div>
      )}
      {compressionWarning && (
        <div
          role="status"
          className="fixed bottom-20 right-4 z-[300] max-w-sm flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 shadow-xl"
        >
          <i className="fa-solid fa-triangle-exclamation mt-0.5"></i>
          <span className="flex-1">{compressionWarning}</span>
          <button
            onClick={() => setCompressionWarning(null)}
            className="text-amber-500 hover:text-amber-700"
            aria-label="Dismiss compression warning"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[300] max-w-sm flex items-start gap-3 rounded-xl border border-red-200 bg-white px-4 py-3 text-sm text-red-700 shadow-xl"
        >
          <i className="fa-solid fa-triangle-exclamation mt-0.5"></i>
          <span className="flex-1">{errorMessage}</span>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-400 hover:text-red-600"
            aria-label="Dismiss error"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}
      <img ref={sourceImageRef} src={image || ''} className="hidden" alt="Source" />
    </div>
  );
};

export default App;