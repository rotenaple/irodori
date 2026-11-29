import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ColorGroup, ColorInstance, ImageFeature, PixelArtConfig, PixelRegion, ProcessingState, RecolorMode, ShapeSelection, TintSettings, Supergroup } from './types';
import {
  hexToHsl,
  calculateGroupBaseHue,
  applyTintToHex,
  groupHasCoherentHue,
  type ExtractionResult,
} from './utils/colorUtils';
import {
  mergeGroups as mergeGroupsOp,
  moveColorToGroup as moveColorToGroupOp,
  recomputeGroups as recomputeGroupsOp,
  removeLayerOrGroup as removeLayerOrGroupOp,
  createEmptyGroupState,
  mergeColorInstances,
  moveFeatureToGroup,
} from './utils/groupOperations';
import { buildEffectiveTints, buildPalette } from './utils/paletteBuilder';
import { rasterizeRegions, buildSpanIndex, spansOverlapIndex, subtractSpans, summarizeSpans } from './utils/processing/regions';
import { buildRecolorPlan } from './utils/recolorPlan';
import { recolorSvg } from './utils/svgRecolor';
import { extractSvgColors } from './utils/svgColorExtraction';
import { JobGuard } from './utils/jobGuard';
import { formatSize } from './utils/formatUtils';
import {
  buildDebugConfig,
  debugConfigFileName,
  decodeLabelMap,
  deserializeGroupState,
  parseDebugConfig,
} from './utils/debugConfig';
import type { DebugConfig, WorkerParameters } from './types';
import { useGroupHistory } from './hooks/useGroupHistory';
import { useGroupingDistance } from './hooks/useGroupingDistance';
import { Header } from './components/Header';
import { DebugPanel } from './components/DebugPanel';
import { ControlPanel } from './components/ControlPanel';
import { ImageWorkspace } from './components/ImageWorkspace';
import { ColorPickerModal } from './components/ColorPickerModal';
import { TintModal } from './components/TintModal';

const nextRegionLabel = (regions: PixelRegion[]): number =>
  regions.reduce((max, region) => Math.max(max, region.label ?? 0), 0) + 1;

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
    regions,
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

  const [regionLabelMap, setRegionLabelMap] = useState<Uint32Array | null>(null);
  const [features, setFeatures] = useState<ImageFeature[]>([]);
  const [featureSelection, setFeatureSelection] = useState<{ spans: import('./types').RleSpan[]; nonce: number } | null>(null);
  const [hoveredFeatureId, setHoveredFeatureId] = useState<string | null>(null);
  const [fullColorList, setFullColorList] = useState<ColorInstance[]>([]);
  const [totalSamples, setTotalSamples] = useState<number>(0);
  const [draggedItem, setDraggedItem] = useState<import('./types').DraggedItem | null>(null);

  // Debug / reproduction snapshots. ?debug=1 opens the panel on load so a
  // reporter can share an exact config without a long back-and-forth.
  const [debugEnabled, setDebugEnabled] = useState(
    () => new URLSearchParams(window.location.search).get('debug') === '1'
  );
  const [debugStatus, setDebugStatus] = useState<string | null>(null);
  // A snapshot awaiting replay: the image-load effect skips auto-analysis so
  // the restored groups are not immediately overwritten.
  const restoreConfigRef = useRef<DebugConfig | null>(null);
  const [imageLoadNonce, setImageLoadNonce] = useState(0);

  const {
    distance: colorGroupingDistance,
    distanceRef: groupingDistanceRef,
    change: handleGroupingDistanceChange,
    setImmediately: setGroupingDistanceImmediately,
  } = useGroupingDistance({ fullColorList, totalSamples, features, regions, commitGroupState });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceImageRef = useRef<HTMLImageElement>(null);
  const processedUrlRef = useRef<string | null>(null);
  const jobGuardRef = useRef<JobGuard>(new JobGuard());
  const cancelProcessingRef = useRef<() => void>(() => {});
  const analysisWorkerRef = useRef<Worker | null>(null);
  const analysisJobRef = useRef<JobGuard>(new JobGuard());

  const applyColorExtraction = useCallback((
    extraction: Pick<ExtractionResult, 'groups' | 'allGroups' | 'totalSamples'>,
    width: number,
    height: number,
    extractedRegions: import('./types').PixelRegion[] = [],
    extractedLabelMap?: Uint32Array,
    extractedFeatures: ImageFeature[] = []
  ) => {
    const allFoundColors: ColorInstance[] = [];
    extraction.allGroups.forEach((group) => allFoundColors.push(...group.members));
    setFullColorList(allFoundColors);
    setTotalSamples(extraction.totalSamples);

    const THRESHOLD_PERCENT = 0.0025;
    const pixelThreshold = extraction.totalSamples * THRESHOLD_PERCENT;
    const significantGroups = extraction.groups
      .filter((group) => group.totalCount >= pixelThreshold)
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

    // Features belong to colour groups by default. Re-home any feature whose
    // nearest analysis group was filtered out of the visible top groups.
    const groupedFeatures = extractedFeatures.map((feature) => {
      if (significantGroups.some((group) => group.id === feature.groupId)) return feature;
      const rgb = feature.meanHex;
      let nearest = significantGroups[0]?.id;
      let best = Infinity;
      const parsed = /^#([0-9a-f]{6})$/i.exec(rgb);
      if (parsed && significantGroups.length > 0) {
        const n = parseInt(parsed[1], 16);
        const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        for (const group of significantGroups) {
          const grp = /^#([0-9a-f]{6})$/i.exec(group.representativeHex ?? group.members[0]?.hex ?? '');
          if (!grp) continue;
          const m = parseInt(grp[1], 16);
          const gr = (m >> 16) & 255, gg = (m >> 8) & 255, gb = m & 255;
          const dr = r - gr, dg = g - gg, db = b - gb;
          const distance = (dr * dr * 306 + dg * dg * 601 + db * db * 117) >> 10;
          if (distance < best) { best = distance; nearest = group.id; }
        }
      }
      return { ...feature, groupId: nearest };
    });
    const featureIdsByGroup: Record<string, string[]> = {};
    for (const feature of groupedFeatures) {
      if (!feature.groupId) continue;
      (featureIdsByGroup[feature.groupId] ??= []).push(feature.id);
    }
    const regionIdsByGroup: Record<string, string[]> = {};
    for (const region of extractedRegions) {
      if (!region.colorGroupId) continue;
      (regionIdsByGroup[region.colorGroupId] ??= []).push(region.id);
    }

    // Keep every extracted region: the label map indexes this exact array, so
    // filtering it would shift all region ordinals. Regions whose group is not
    // shown simply fall back to colour lookup in the worker.
    setRegionLabelMap(extractedLabelMap ?? null);
    setFeatures(groupedFeatures);
    setFeatureSelection(null);
    resetGroupState({
      colorGroups: significantGroups.map((group) => ({
        ...group,
        featureIds: featureIdsByGroup[group.id] ?? [],
        regionIds: regionIdsByGroup[group.id] ?? [],
      })),
      regions: extractedRegions,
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
        if (response.result.suggestedThreshold !== undefined) {
          setGroupingDistanceImmediately(response.result.suggestedThreshold);
        }
        if (response.result.suggestedMode) {
          setRecolorMode(response.result.suggestedMode);
        }
        setHasTransparency(response.result.hasTransparency);
        if (response.result.includedColors) {
          applyColorExtraction(
            response.result,
            response.result.width,
            response.result.height,
            response.result.regions,
            response.result.labelMap,
            response.result.features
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
  }, [applyColorExtraction, setGroupingDistanceImmediately, setRecolorMode]);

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
  const handleMobileView = useCallback((id: string, type: 'group' | 'color') => {
    setMobileViewTarget(prev => {
      if (type === 'color') return { id, type };
      if (type === 'group') {
        if (prev?.id === id && prev.type === 'group') return null; // Toggle off
        return { id, type };
      }
      return { id, type };
    });
  }, []);

  const handleImageUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (processingState === 'processing' || jobGuardRef.current.activeJobId !== null) {
        cancelProcessingRef.current();
      }
      if (processedUrlRef.current) {
        URL.revokeObjectURL(processedUrlRef.current);
        processedUrlRef.current = null;
      }
      setErrorMessage(null);
      setCompressionWarning(null);
      setProcessingProgress(0);
      setProcessedSize(0);
      setImageDimensions(null);
      restoreConfigRef.current = null;
      setFullColorList([]);
      setTotalSamples(0);
      setRegionLabelMap(null);
      setFeatures([]);
      setFeatureSelection(null);
      setHoveredFeatureId(null);
      setHoveredColor(null);
      setHoveredGroupId(null);
      setEditTarget(null);
      setTintModalGroupId(null);
      setDraggedItem(null);
      setOriginalFileName(file.name);
      setOriginalSize(file.size);
      // A long analysis must not keep the new image queued behind it.
      analysisJobRef.current.cancel();
      createAnalysisWorker();
      const isFileSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
      setIsSvg(isFileSvg);

      if (isFileSvg) {
        const textReader = new FileReader();
        textReader.onload = (event) => setSvgContent(event.target?.result as string);
        textReader.readAsText(file);
        setDisableScaling(true);
        setDisablePostProcessing(true);
        setGroupingDistanceImmediately(15); // SVG uses tighter grouping
        // SVG is vector paint: do not inherit tint mode from a previous raster.
        setRecolorMode('palette');
      } else {
        setSvgContent(null);
        setDisableScaling(false);
        setDisablePostProcessing(false);
        setGroupingDistanceImmediately(45); // Raster images use looser grouping
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        setImage(event.target?.result as string);
        setImageLoadNonce((nonce) => nonce + 1);
        setProcessedImage(null);
        setProcessedBlob(null);
        setRegionLabelMap(null);
        setFeatures([]);
        setFeatureSelection(null);
        setProcessingState('idle');
        resetGroupState(createEmptyGroupState());
        setActiveTab('original');
        setMobileViewTarget(null);
      };
      reader.readAsDataURL(file);
    }
  }, [processingState, setGroupingDistanceImmediately, resetGroupState, createAnalysisWorker]);

  useEffect(() => {
    if (!image || !sourceImageRef.current) return;

    let cancelled = false;
    const restoring = restoreConfigRef.current;
    analysisJobRef.current.cancel();
    setHasTransparency(restoring ? (restoring.parameters.hasTransparency ?? false) : false);

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      // When replaying a snapshot the restored dimensions/group state are
      // authoritative; re-analysis must not clobber them.
      if (!restoring) setImageDimensions({ width: img.width, height: img.height });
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

      if (restoring) {
        restoreConfigRef.current = null;
        return;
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
            autoThreshold: !isSvg,
          }, [bitmap]);
        })
        .catch((err) => {
          if (!analysisJobRef.current.isCurrent(jobId)) return;
          setErrorMessage(
            `Could not analyze the source image: ${err instanceof Error ? err.message : String(err)}`
          );
        });
    };
    img.onerror = () => {
      if (cancelled) return;
      // A bad data URL must not leave replay suppression armed forever.
      restoreConfigRef.current = null;
      setErrorMessage('Could not decode the source image. The file may be corrupt.');
    };
    img.src = image;

    return () => {
      cancelled = true;
    };
  }, [image, imageLoadNonce, isSvg, svgContent, applyColorExtraction, groupingDistanceRef]);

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

  const moveColorToGroup = useCallback((
    colorHex: string,
    sourceGroupId: string,
    targetGroupId: string | 'new'
  ) => {
    commitGroupState((prev) => moveColorToGroupOp(prev, colorHex, sourceGroupId, targetGroupId));
  }, [commitGroupState]);

  const mergeGroups = useCallback((sourceGroupId: string, targetGroupId: string) => {
    commitGroupState((prev) => mergeGroupsOp(prev, sourceGroupId, targetGroupId));
  }, [commitGroupState]);

  const recomputeGroups = useCallback(() => {
    commitGroupState((prev) => recomputeGroupsOp(prev, fullColorList));
  }, [commitGroupState, fullColorList]);

  // The exact, derived configuration for this image. Both "Apply" and the
  // debug export read this single object, so an exported snapshot always
  // matches what actually produced the output.
  const activeTints = useMemo(
    () => recolorMode === 'tint'
      ? buildEffectiveTints({ enabledGroups, selectedInGroup, tintOverrides, colorGroups, supergroups })
      : {},
    [recolorMode, enabledGroups, selectedInGroup, tintOverrides, colorGroups, supergroups]
  );

  const palette = useMemo(
    () => buildPalette({
      enabledGroups,
      selectedInGroup,
      colorOverrides,
      tintOverrides,
      colorGroups,
      supergroups,
      preserveShading: false,
      mode: recolorMode,
      tints: activeTints,
    }),
    [enabledGroups, selectedInGroup, colorOverrides, tintOverrides, colorGroups, supergroups, recolorMode, activeTints]
  );

  const workerParameters: WorkerParameters = useMemo(() => ({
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
    tintOverrides: activeTints,
    regions,
    sourceWidth: imageDimensions?.width,
    sourceHeight: imageDimensions?.height,
  }), [
    upscaleFactor, denoiseRadius, edgeProtection, disablePostProcessing, disableRecoloring,
    disableScaling, palette, colorGroups, enabledGroups, smoothingLevels, vertexInertia,
    alphaSmoothness, preserveTransparency, hasTransparency, pixelArtConfig, recolorMode,
    activeTints, regions, imageDimensions,
  ]);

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
  cancelProcessingRef.current = cancelProcessing;

  /** Serialise everything that produced the current (or next) output. */
  const exportDebugConfig = useCallback(async () => {
    if (!image) {
      setDebugStatus('Load an image before exporting a config.');
      return;
    }
    try {
      let sha256: string | undefined;
      try {
        const bytes = await (await fetch(image)).arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        sha256 = Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join('');
      } catch {
        // Hashing is a convenience; the embedded data URL is authoritative.
      }

      const config = buildDebugConfig({
        source: {
          fileName: originalFileName,
          isSvg,
          width: imageDimensions?.width ?? null,
          height: imageDimensions?.height ?? null,
          sizeBytes: originalSize,
          sha256,
          dataUrl: image,
          svgContent,
        },
        parameters: workerParameters,
        recolorMode,
        groupingDistance: colorGroupingDistance,
        fullColorList,
        totalSamples,
        features,
        imageDimensions,
        regionLabelMap,
        groupState,
      });
      const blob = new Blob([JSON.stringify(config)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = debugConfigFileName(originalFileName);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setDebugStatus(
        `Exported ${debugConfigFileName(originalFileName)} (${(blob.size / 1024).toFixed(0)} KB). ` +
        'Attach it to your issue report — it contains the source image and every setting.'
      );
    } catch (err) {
      setDebugStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [
    image, originalFileName, isSvg, imageDimensions, originalSize, svgContent,
    workerParameters, recolorMode, colorGroupingDistance, fullColorList, totalSamples,
    features, regionLabelMap, groupState,
  ]);

  /** Replay a snapshot exactly: restore state, then suppress auto-analysis. */
  const importDebugConfig = useCallback((text: string, fileName: string) => {
    try {
      const config = parseDebugConfig(text);
      cancelProcessingRef.current();
      if (processedUrlRef.current) {
        URL.revokeObjectURL(processedUrlRef.current);
        processedUrlRef.current = null;
      }

      restoreConfigRef.current = config;
      const params = config.parameters;
      const dataUrl = config.source.dataUrl;
      if (!dataUrl) {
        throw new Error('The debug config does not contain a source image.');
      }
      analysisJobRef.current.cancel();
      createAnalysisWorker();
      setUpscaleFactor(params.upscaleFactor);
      setDenoiseRadius(params.denoiseRadius);
      setEdgeProtection(params.edgeProtection);
      setSmoothingLevels(params.smoothingLevels);
      setVertexInertia(params.vertexInertia);
      setAlphaSmoothness(params.alphaSmoothness);
      setDisablePostProcessing(params.disablePostProcessing);
      setDisableRecoloring(params.disableRecoloring);
      setDisableScaling(params.disableScaling);
      setPreserveTransparency(params.preserveTransparency);
      setHasTransparency(params.hasTransparency ?? false);
      setPixelArtConfig(params.pixelArtConfig ?? {
        enabled: false, pixelWidth: 8, pixelHeight: 8, lockAspect: true,
        showGrid: true, offsetX: 0, offsetY: 0, lockOffset: true,
      });
      setRecolorMode(params.recolorMode ?? 'palette');
      setGroupingDistanceImmediately(config.session.groupingDistance);

      const restoredState = deserializeGroupState(config.session.groupState);
      const dimensions = config.session.imageDimensions;
      const legacyLabelMap = decodeLabelMap(config.session.regionLabelMapBase64);
      const rebuiltLabelMap = dimensions
        ? rasterizeRegions(restoredState.regions, dimensions.width, dimensions.height, dimensions.width, dimensions.height)
        : null;

      setFullColorList(config.session.fullColorList ?? []);
      setTotalSamples(config.session.totalSamples ?? 0);
      setFeatures(config.session.features ?? []);
      setImageDimensions(dimensions ?? null);
      // New exports omit the label map (it is derivable); older ones carry it.
      setRegionLabelMap(legacyLabelMap ? new Uint32Array(legacyLabelMap) : rebuiltLabelMap);
      resetGroupState(restoredState);

      setFeatureSelection(null);
      setHoveredFeatureId(null);
      setHoveredColor(null);
      setHoveredGroupId(null);
      setEditTarget(null);
      setTintModalGroupId(null);
      setDraggedItem(null);
      setOriginalFileName(config.source.fileName || fileName);
      setOriginalSize(config.source.sizeBytes ?? 0);
      setIsSvg(config.source.isSvg);
      setSvgContent(config.source.svgContent ?? null);
      setProcessedImage(null);
      setProcessedBlob(null);
      setProcessedSize(0);
      setProcessingState('idle');
      setProcessingProgress(0);
      setActiveTab('original');
      setMobileViewTarget(null);
      setErrorMessage(null);
      setCompressionWarning(null);
      // Re-run the load effect even when the data URL is unchanged.
      setImageLoadNonce((nonce) => nonce + 1);
      setImage(dataUrl);

      setDebugStatus(
        `Loaded ${fileName} (exported ${config.createdAt}). Click Apply to reproduce the exact output.`
      );
    } catch (err) {
      restoreConfigRef.current = null;
      setDebugStatus(`Load failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [setGroupingDistanceImmediately, resetGroupState, createAnalysisWorker]);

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

    // `activeTints` and `workerParameters` are derived once above and shared
    // with the debug export so a snapshot always mirrors this exact call.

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
        parameters: workerParameters,
      }, [imageBitmap]);
    } catch (err) {
      jobGuardRef.current.cancel();
      setProcessingState('idle');
      setProcessingProgress(0);
      setErrorMessage(`Could not read the source image: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const addManualLayer = useCallback((hex: string = '#ffffff') => {
    const id = `manual-${typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2, 11)}`;
    commitGroupState((prev) => ({
      ...prev,
      manualLayerIds: [...prev.manualLayerIds, id],
      selectedInGroup: { ...prev.selectedInGroup, [id]: hex },
      enabledGroups: new Set(prev.enabledGroups).add(id),
    }));
  }, [commitGroupState]);

  const removeManualLayer = useCallback((id: string) => {
    commitGroupState((prev) => removeLayerOrGroupOp(prev, id));
  }, [commitGroupState]);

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

  const moveFeature = useCallback((
    feature: ImageFeature,
    sourceGroupId: string,
    targetGroupId: string | 'new'
  ) => {
    commitGroupState((prev) => {
      const next = moveFeatureToGroup(prev, feature, sourceGroupId, targetGroupId);
      const target = targetGroupId === 'new'
        ? next.colorGroups[next.colorGroups.length - 1]?.id
        : targetGroupId;
      if (!target) return next;

      // The feature's pixels must actually change group in the worker too.
      const featureIndex = buildSpanIndex(feature.spans);
      const removedIds = new Set<string>();
      const remainingRegions: PixelRegion[] = [];
      for (const region of prev.regions) {
        if (!spansOverlapIndex(region.spans, featureIndex)) {
          remainingRegions.push(region);
          continue;
        }
        // Keep the part of the region the feature does not cover. Deleting
        // whole regions used to silently remove a large background shape.
        const remainder = subtractSpans(region.spans, feature.spans);
        if (remainder.length === 0) {
          removedIds.add(region.id);
        } else {
          const summary = summarizeSpans(remainder);
          remainingRegions.push({
            ...region,
            spans: remainder,
            bbox: summary.bbox,
            centroid: summary.centroid,
            pixelCount: summary.pixelCount,
          });
        }
      }

      const region: PixelRegion = {
        id: `region-feature-${feature.id}`,
        label: nextRegionLabel(prev.regions),
        colorGroupId: target,
        memberHex: feature.meanHex,
        bbox: { ...feature.bbox },
        centroid: { ...feature.centroid },
        pixelCount: feature.pixelCount,
        spans: feature.spans,
        manual: true,
      };
      return {
        ...next,
        regions: [...remainingRegions, region],
        colorGroups: next.colorGroups.map((group) => {
          const regionIds = (group.regionIds ?? []).filter((id) => !removedIds.has(id));
          return group.id === target
            ? { ...group, regionIds: [...regionIds, region.id] }
            : { ...group, regionIds };
        }),
      };
    });
  }, [commitGroupState]);

  const selectFeature = useCallback((picked: ImageFeature[]) => {
    setFeatureSelection({ spans: picked.flatMap((feature) => feature.spans), nonce: Date.now() });
  }, []);

  const commitShapeSelection = useCallback((
    selection: ShapeSelection,
    action: 'assign' | 'new',
    groupId: string
  ) => {
    // Features fully covered by this selection become manual regions; drop
    // them from the feature list so a later regroup cannot re-home them.
    const fullyCoveredFeatures = new Set<string>();
    for (const feature of features) {
      if (subtractSpans(feature.spans, selection.spans).length === 0) {
        fullyCoveredFeatures.add(feature.id);
      }
    }
    commitGroupState((prev) => {
      const makeId = (prefix: string) =>
        `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 11)}`;
      const samples = selection.samples ?? [];
      const selectionIndex = buildSpanIndex(selection.spans);
      const removedIds = new Set(selection.sourceRegionIds ?? []);
      const remainingRegions: PixelRegion[] = [];

      for (const region of prev.regions) {
        if (!spansOverlapIndex(region.spans, selectionIndex)) {
          remainingRegions.push(region);
          continue;
        }
        // Remove only the selected pixels. A detail brush over part of a
        // background used to delete the whole region and lose its ownership.
        const remainder = subtractSpans(region.spans, selection.spans);
        if (remainder.length === 0) {
          removedIds.add(region.id);
        } else {
          const summary = summarizeSpans(remainder);
          remainingRegions.push({
            ...region,
            spans: remainder,
            bbox: summary.bbox,
            centroid: summary.centroid,
            pixelCount: summary.pixelCount,
          });
        }
      }

      let colorGroups: ColorGroup[] = prev.colorGroups.map((group) => ({
        ...group,
        regionIds: (group.regionIds ?? []).filter((id) => !removedIds.has(id)),
        featureIds: (group.featureIds ?? []).filter((id) => !fullyCoveredFeatures.has(id)),
      }));
      let selectedInGroup = prev.selectedInGroup;
      let enabledGroups = prev.enabledGroups;
      let targetGroupId = groupId;

      if (action === 'new') {
        targetGroupId = makeId('manual');
        const members = samples.length > 0
          ? samples
          : [{ hex: '#ffffff', rgb: { r: 255, g: 255, b: 255 }, count: selection.pixelCount }];
        const newGroup: ColorGroup = {
          id: targetGroupId,
          members,
          totalCount: members.reduce((sum, member) => sum + member.count, 0),
          representativeHex: members[0].hex,
          baseHue: calculateGroupBaseHue(members),
          regionIds: [],
          deletable: true,
        };
        colorGroups = [...colorGroups, newGroup];
        selectedInGroup = { ...prev.selectedInGroup, [targetGroupId]: members[0].hex };
        enabledGroups = new Set(prev.enabledGroups).add(targetGroupId);
      }

      const summary = summarizeSpans(selection.spans);
      const region: PixelRegion = {
        id: makeId('region-manual'),
        label: nextRegionLabel(prev.regions),
        colorGroupId: targetGroupId,
        memberHex: selectedInGroup[targetGroupId] ?? '#ffffff',
        bbox: summary.bbox,
        pixelCount: selection.pixelCount,
        centroid: summary.centroid,
        spans: selection.spans,
        manual: true,
      };

      colorGroups = colorGroups.map((group) => {
        if (group.id !== targetGroupId) return group;
        // A brand-new group already owns its sampled colours; assigning to an
        // existing group merges the selection's colours into it.
        const members = action === 'new'
          ? group.members
          : mergeColorInstances(group.members, samples);
        return {
          ...group,
          members,
          totalCount: members.reduce((sum, member) => sum + member.count, 0),
          regionIds: [...(group.regionIds ?? []), region.id],
        };
      });

      return {
        ...prev,
        colorGroups,
        regions: [...remainingRegions, region],
        selectedInGroup,
        enabledGroups,
      };
    });
    if (fullyCoveredFeatures.size > 0) {
      setFeatures((prev) => prev.filter((feature) => !fullyCoveredFeatures.has(feature.id)));
    }
  }, [commitGroupState, features]);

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
    return applyTintToHex(baseHex, baseHue, {
      ...tint,
      representativeHex: group?.representativeHex ?? baseHex,
      groupHasHue: group ? groupHasCoherentHue(group.members) : false,
    });
  };

  const effectiveHoveredGroupId = mobileViewTarget?.type === 'group' ? mobileViewTarget.id : hoveredGroupId;
  const effectiveHoveredColor = mobileViewTarget?.type === 'color' ? mobileViewTarget.id : hoveredColor;

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden">
      <Header
        debugEnabled={debugEnabled}
        onToggleDebug={() => setDebugEnabled((enabled) => !enabled)}
      />
      {debugEnabled && (
        <DebugPanel
          fileName={originalFileName}
          dimensions={imageDimensions}
          groupCount={colorGroups.length}
          regionCount={regions.length}
          featureCount={features.length}
          recolorMode={recolorMode}
          groupingDistance={colorGroupingDistance}
          status={debugStatus}
          onExport={exportDebugConfig}
          onImport={importDebugConfig}
          onClose={() => setDebugEnabled(false)}
        />
      )}
      <main className="flex-1 w-full max-w-[1600px] mx-auto flex flex-col md:flex-row min-h-0 overflow-hidden">
        {/*
          Mobile tabs are pure CSS (hidden radios + sibling selectors), so
          switching views never re-renders the React tree. Both panes stay
          mounted and their visibility is toggled by the browser only.
        */}
        <input type="radio" name="mobile-view" id="mobile-view-edit" className="mobile-view-radio sr-only" defaultChecked aria-label="Edit view" data-testid="mobile-tab-edit" />
        <input type="radio" name="mobile-view" id="mobile-view-preview" className="mobile-view-radio sr-only" aria-label="Preview view" data-testid="mobile-tab-preview" />
        <div className="mobile-tabs md:hidden flex-none flex gap-1 p-1.5 border-b border-ink/10 bg-white">
          <label htmlFor="mobile-view-edit" className="mobile-tab-label flex-1 text-center py-2 rounded-lg text-ui-xs font-bold uppercase tracking-widest text-ink/50 cursor-pointer">
            <i className="fa-solid fa-sliders mr-2"></i>Edit
          </label>
          <label htmlFor="mobile-view-preview" className="mobile-tab-label flex-1 text-center py-2 rounded-lg text-ui-xs font-bold uppercase tracking-widest text-ink/50 cursor-pointer">
            <i className="fa-solid fa-image mr-2"></i>Preview
          </label>
        </div>

        <div className="mobile-panes relative flex-1 min-h-0 overflow-hidden flex md:flex-row">
        <aside className="mobile-pane-edit absolute inset-0 md:static md:inset-auto order-2 md:order-1 w-full md:w-96 lg:w-[420px] px-0 md:pl-10 flex-1 md:flex-none md:h-full border-r border-ink/5 bg-white z-10 min-h-0 flex flex-col">
          <div className="px-4 md:px-6 py-3 md:py-4 overflow-y-auto custom-scrollbar flex-1 min-h-0">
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
              colorGroups={colorGroups} regions={regions} features={features}
              onSelectFeature={selectFeature} onMoveFeature={moveFeature}
              onHoverFeature={setHoveredFeatureId} hoveredFeatureId={hoveredFeatureId} manualLayerIds={manualLayerIds}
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
          <div className="px-4 md:px-6 py-2 md:py-4 z-20 bg-white border-t border-ink/5 flex-none">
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
        <section className="mobile-pane-preview absolute inset-0 md:static md:inset-auto order-1 md:order-2 flex-1 min-h-0 pt-1 pb-1 md:pt-2 md:pb-2 px-2 md:px-4 md:pr-16 md:pl-6 flex flex-col bg-canvas min-w-0 border-b md:border-b-0 md:border-l border-ink/5 overflow-y-auto">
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
              regions={regions}
              regionLabelMap={regionLabelMap}
              featureSelection={featureSelection}
              features={features}
              hoveredFeatureId={hoveredFeatureId}
              onCommitSelection={commitShapeSelection}
              resetToken={imageLoadNonce}
            />
          </div>

          {/* Apply/Download stay reachable while inspecting the preview. */}
          <div className="md:hidden flex-none flex gap-2 pt-2">
            <button
              onClick={processImage}
              disabled={!image || (!disableRecoloring && palette.length === 0) || processingState === 'processing'}
              data-testid="preview-apply"
              className="flex-1 bg-ink text-white rounded-xl py-2.5 font-bold uppercase tracking-widest text-ui-xs disabled:opacity-40"
            >
              <i className="fa-solid fa-wand-magic-sparkles mr-2"></i>Apply
            </button>
            {processedImage && processingState !== 'processing' && (
              <button
                onClick={downloadImage}
                data-testid="preview-download"
                className="flex-1 bg-accent text-white rounded-xl py-2.5 font-bold uppercase tracking-widest text-ui-xs"
              >
                <i className="fa-solid fa-download mr-2"></i>Download
              </button>
            )}
          </div>
        </section>
        </div>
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
              const memberRepresentatives: Record<string, string> = {};
              const memberGroupHasHue: Record<string, boolean> = {};
              supergroup.memberGroupIds.forEach(gid => {
                const group = colorGroups.find(g => g.id === gid);
                if (!group) return;
                const hex = selectedInGroup[gid] || group.representativeHex || group.members[0]?.hex || '#000000';
                memberBaseHues[hex.toLowerCase()] = group.baseHue ?? hexToHsl(hex)?.h ?? 0;
                memberRepresentatives[hex.toLowerCase()] = group.representativeHex ?? hex;
                memberGroupHasHue[hex.toLowerCase()] = groupHasCoherentHue(group.members);
              });

              return (
                <TintModal
                  groupId={tintModalGroupId}
                  baseHue={calculateGroupBaseHue(members)}
                  currentSettings={supergroup.tint}
                  colorMembers={members}
                  representativeHex={members[0]?.hex}
                  groupHasHue={groupHasCoherentHue(members)}
                  memberBaseHues={memberBaseHues}
                  memberRepresentatives={memberRepresentatives}
                  memberGroupHasHue={memberGroupHasHue}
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
                representativeHex={colorGroups.find(g => g.id === tintModalGroupId)?.representativeHex
                  ?? colorGroups.find(g => g.id === tintModalGroupId)?.members[0]?.hex}
                groupHasHue={
                  (() => {
                    const group = colorGroups.find(g => g.id === tintModalGroupId);
                    return group ? groupHasCoherentHue(group.members) : false;
                  })()
                }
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