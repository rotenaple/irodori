import React, { useState, useRef, useEffect, useCallback, useLayoutEffect, useMemo } from 'react';
import { formatSize } from '../utils/formatUtils';
import { hexToRgb, hslToRgb, rgbToHex, rgbToHsl } from '../utils/colorUtils';
import {
  buildHighlightMasks,
  createPixelHexReader,
  rgbaKey,
  type HighlightMasks,
} from '../utils/highlightMasks';
import { perceptualDistSq } from '../utils/processing/distance';
import { ColorGroup, ColorInstance, ImageFeature, PixelArtConfig, PixelRegion, RleSpan, ShapeSelection } from '../types';

export interface FeatureSelectionRequest {
  spans: RleSpan[];
  nonce: number;
}

interface ImageWorkspaceProps {
  image: string | null;
  processedImage: string | null;
  activeTab: 'original' | 'processed';
  setActiveTab: (t: 'original' | 'processed') => void;
  originalSize: number;
  processedSize: number;
  canvasRef: React.RefObject<HTMLCanvasElement>;
  onAddFromMagnifier: (hex: string) => void;
  hoveredColor: string | null;
  hoveredGroupId: string | null;
  colorGroups: ColorGroup[];
  isSvg: boolean;
  mobileViewTarget: { id: string, type: 'group' | 'color' } | null;
  onClearMobileView: () => void;
  pixelArtConfig: PixelArtConfig;
  regions: PixelRegion[];
  /** Detected parts, for hover highlighting from the left bar. */
  features: ImageFeature[];
  /** Source-resolution pixel -> region label map from analysis. */
  regionLabelMap: Uint32Array | null;
  /** A feature picked from the left bar, applied to the raw-pixel mask. */
  featureSelection: FeatureSelectionRequest | null;
  /** Part hovered in the left bar, highlighted over the source image. */
  hoveredFeatureId?: string | null;
  /** Commit a structure-aware selection to the region model. */
  onCommitSelection: (selection: ShapeSelection, action: 'assign' | 'new', groupId: string) => void;
  /** Changes on every upload/replay so transient selection state resets. */
  resetToken?: number;
}

type SelectionTool = 'pan' | 'select' | 'brush' | 'detail' | 'unassigned' | 'eraser';

const MAGNIFIER_SIZE = 245;
const ZOOM_PIXELS = 35;
const VISUAL_PIXEL_SIZE = MAGNIFIER_SIZE / ZOOM_PIXELS;

export const ImageWorkspace: React.FC<ImageWorkspaceProps> = ({
  image, processedImage, activeTab, setActiveTab,
  originalSize, processedSize, canvasRef, onAddFromMagnifier,
  hoveredColor, hoveredGroupId, colorGroups,
  isSvg,
  mobileViewTarget,
  onClearMobileView,
  pixelArtConfig,
  regions,
  features,
  regionLabelMap,
  featureSelection,
  hoveredFeatureId,
  onCommitSelection,
  resetToken
}) => {
  const [magnifierPos, setMagnifierPos] = useState<{
    screenX: number,
    screenY: number,
    locked: boolean,
    hex: string,
    px: number,
    py: number,
    sourceWidth: number,
    sourceHeight: number
  } | null>(null);

  // Ref for the outer flexible container
  const parentRef = useRef<HTMLDivElement>(null);
  // Ref for the tight wrapper around the image
  const containerRef = useRef<HTMLDivElement>(null);

  // Cached source pixels used by the highlight overlay and magnifier. These
  // live in state rather than refs so the overlay re-renders when a new image
  // is decoded. Keeping them in memory removes per-frame getImageData calls.
  const [sourceData, setSourceData] = useState<Uint32Array | null>(null);
  const [sourceDimensions, setSourceDimensions] = useState<{ w: number, h: number } | null>(null);
  const [processedData, setProcessedData] = useState<Uint32Array | null>(null);
  const [processedDimensions, setProcessedDimensions] = useState<{ w: number, h: number } | null>(null);

  const targetPosRef = useRef<{ x: number, y: number } | null>(null);
  const currentPosRef = useRef<{ x: number, y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const selectionToolRef = useRef<SelectionTool>('select');

  const [layoutDims, setLayoutDims] = useState<{ width: number, height: number } | null>(null);
  const [activeImageDims, setActiveImageDims] = useState<{ width: number, height: number } | null>(null);

  // 1. Load Processed Image and cache its pixels for the magnifier.
  useEffect(() => {
    let cancelled = false;
    if (!processedImage) {
      setProcessedData(null);
      setProcessedDimensions(null);
      return;
    }

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const offCanvas = document.createElement('canvas');
      offCanvas.width = img.width;
      offCanvas.height = img.height;
      const ctx = offCanvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, img.width, img.height);
        setProcessedData(new Uint32Array(imageData.data.buffer));
        setProcessedDimensions({ w: img.width, h: img.height });
      }

      if (activeTab === 'processed') {
        setActiveImageDims({ width: img.width, height: img.height });
      }
    };
    img.src = processedImage;
    return () => { cancelled = true; };
  }, [processedImage, activeTab]);

  // 2. Track Original Image Dims & Cache Data
  useEffect(() => {
    let cancelled = false;
    if (activeTab === 'original' && image) {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        let w = img.width;
        let h = img.height;

        if (w === 0 || h === 0) {
          w = img.naturalWidth || 800;
          h = img.naturalHeight || 600;
        }

        setActiveImageDims({ width: w, height: h });

        const offCanvas = document.createElement('canvas');
        offCanvas.width = w;
        offCanvas.height = h;
        const ctx = offCanvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          // Store as Uint32 for fast copying and O(1) magnifier reads.
          setSourceData(new Uint32Array(imageData.data.buffer));
          setSourceDimensions({ w, h });
        }
      };
      img.src = image;
    } else {
      setSourceData(null);
      setSourceDimensions(null);
    }
    return () => { cancelled = true; };
  }, [image, activeTab, isSvg]);

  // Precompute group masks once per image/group change. Hovering then only
  // walks the matching pixel indices instead of scanning the full image.
  const highlightMasks = useMemo(
    () => (sourceData && !isSvg ? buildHighlightMasks(sourceData, colorGroups) : null),
    [sourceData, colorGroups, isSvg]
  );

  const sourcePixelHex = useMemo(
    () => (sourceData ? createPixelHexReader(sourceData) : null),
    [sourceData]
  );

  const processedPixelHex = useMemo(
    () => (processedData ? createPixelHexReader(processedData) : null),
    [processedData]
  );

  // 3. Layout Logic
  useLayoutEffect(() => {
    if (!parentRef.current || !activeImageDims) return;

    const calculateLayout = () => {
      if (!parentRef.current || !activeImageDims) return;

      const pW = parentRef.current.clientWidth;
      const pH = parentRef.current.clientHeight;
      const isMobile = window.innerWidth < 768;
      const availW = pW - (isMobile ? 0 : 32);
      const availH = pH - (isMobile ? 0 : 32);

      const { width: imgW, height: imgH } = activeImageDims;
      if (!imgW || !imgH) return;

      const imgAspect = imgW / imgH;
      const parentAspect = availW / availH;

      let renderW, renderH;

      if (isMobile) {
        // Mobile: Maximize width, let height grow (scroll)
        renderW = availW;
        renderH = availW / imgAspect;
      } else {
        // Desktop: Contain within available space
        if (imgAspect > parentAspect) {
          renderW = availW;
          renderH = availW / imgAspect;
        } else {
          renderH = availH;
          renderW = availH * imgAspect;
        }
      }

      setLayoutDims({ width: renderW, height: renderH });
    };

    calculateLayout();

    const observer = new ResizeObserver(calculateLayout);
    observer.observe(parentRef.current);

    return () => observer.disconnect();
  }, [activeImageDims]);


  // Cleanup animation frame
  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const updateMagnifierState = useCallback((params: {
    screenX: number,
    screenY: number,
    container: HTMLDivElement,
    sourceWidth: number,
    sourceHeight: number,
    readPixel: (index: number) => string
  }) => {
    const { screenX, screenY, container, sourceWidth: sw, sourceHeight: sh, readPixel } = params;
    if (sw <= 0 || sh <= 0) return null;

    const rect = container.getBoundingClientRect();
    const cw = rect.width;
    const ch = rect.height;

    const scale = Math.min(cw / sw, ch / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const ox = (cw - dw) / 2;
    const oy = (ch - dh) / 2;

    const relMouseX = screenX - rect.left - ox;
    const relMouseY = screenY - rect.top - oy;

    const px = Math.floor(relMouseX / scale);
    const py = Math.floor(relMouseY / scale);

    if (px >= 0 && px < sw && py >= 0 && py < sh) {
      return {
        screenX,
        screenY,
        locked: false,
        hex: readPixel(py * sw + px),
        px,
        py,
        sourceWidth: sw,
        sourceHeight: sh
      };
    }
    return null;
  }, []);

  const animate = useCallback(() => {
    if (!targetPosRef.current || !containerRef.current) return;

    if (!currentPosRef.current) {
      currentPosRef.current = { ...targetPosRef.current };
    }

    const target = targetPosRef.current;
    const current = currentPosRef.current;

    const lerpFactor = 0.15;
    const dx = target.x - current.x;
    const dy = target.y - current.y;

    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      current.x = target.x;
      current.y = target.y;
    } else {
      current.x += dx * lerpFactor;
      current.y += dy * lerpFactor;
    }

    const container = containerRef.current;
    const readPixel = activeTab === 'original' ? sourcePixelHex : processedPixelHex;
    const dimensions = activeTab === 'original' ? sourceDimensions : processedDimensions;

    if (container && readPixel && dimensions) {
      const newState = updateMagnifierState({
        screenX: current.x,
        screenY: current.y,
        container,
        sourceWidth: dimensions.w,
        sourceHeight: dimensions.h,
        readPixel,
      });

      setMagnifierPos(prev => {
        if (prev?.locked) return prev;
        return newState;
      });
    }

    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
      rafRef.current = requestAnimationFrame(animate);
    } else {
      rafRef.current = null;
    }
  }, [activeTab, sourcePixelHex, processedPixelHex, sourceDimensions, processedDimensions, updateMagnifierState]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (selectionToolRef.current !== 'pan' || magnifierPos?.locked) return;
    targetPosRef.current = { x: e.clientX, y: e.clientY };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(animate);
    }
  }, [magnifierPos?.locked, animate]);

  const handleMouseLeave = useCallback(() => {
    if (!magnifierPos?.locked) {
      setMagnifierPos(null);
      targetPosRef.current = null;
      currentPosRef.current = null;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    }
  }, [magnifierPos?.locked]);

  const handleAdd = () => {
    if (magnifierPos) {
      onAddFromMagnifier(magnifierPos.hex);
    }
  };

  const getMagnifierBackgroundSize = () => {
    if (!magnifierPos) return '0 0';
    return `${magnifierPos.sourceWidth * VISUAL_PIXEL_SIZE}px ${magnifierPos.sourceHeight * VISUAL_PIXEL_SIZE}px`;
  };

  const getMagnifierBackgroundPosition = () => {
    if (!magnifierPos) return '0 0';
    const centerXInZoom = (magnifierPos.px + 0.5) * VISUAL_PIXEL_SIZE;
    const centerYInZoom = (magnifierPos.py + 0.5) * VISUAL_PIXEL_SIZE;
    const offsetX = (MAGNIFIER_SIZE / 2) - centerXInZoom;
    const offsetY = (MAGNIFIER_SIZE / 2) - centerYInZoom;
    return `${offsetX}px ${offsetY}px`;
  };

  const magnifierCoords = (() => {
    if (!magnifierPos) return null;
    let left = magnifierPos.screenX - (MAGNIFIER_SIZE / 2);
    let top = magnifierPos.screenY - (MAGNIFIER_SIZE + 40);

    const padding = 20;
    if (left < padding) left = padding;
    if (left + MAGNIFIER_SIZE > window.innerWidth - padding) left = window.innerWidth - MAGNIFIER_SIZE - padding;
    if (top < padding) top = magnifierPos.screenY + 40;
    if (top + MAGNIFIER_SIZE > window.innerHeight - padding) top = window.innerHeight - MAGNIFIER_SIZE - padding;

    return { top, left };
  })();

  // --- STRUCTURE-AWARE SELECTION ---
  // The analysis worker supplies a label map giving the region under every
  // source pixel. Selection works on whole regions, so a rough stroke snaps to
  // the actual shapes in the image instead of painting an imprecise circle.
  const [selectionTool, setSelectionTool] = useState<SelectionTool>('select');
  useEffect(() => {
    selectionToolRef.current = selectionTool;
    // The magnifier belongs to the inspect tool; a stale one would intercept
    // part clicks after switching back to select.
    if (selectionTool !== 'pan') setMagnifierPos(null);
  }, [selectionTool]);
  const [hitRadius, setHitRadius] = useState(6);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showAdjustHelp, setShowAdjustHelp] = useState(false);
  const [targetGroupId, setTargetGroupId] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<Set<number>>(() => new Set());
  const [hoveredLabel, setHoveredLabel] = useState<number | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);
  const drawingRef = useRef(false);
  /** Raw pixels selected by the detail brush or the unassigned-pixel wand. */
  const detailMaskRef = useRef<Uint8Array | null>(null);

  useEffect(() => {
    detailMaskRef.current = sourceDimensions
      ? new Uint8Array(sourceDimensions.w * sourceDimensions.h)
      : null;
  }, [sourceDimensions]);

  // A feature chosen in the left bar becomes the current raw-pixel selection.
  useEffect(() => {
    const mask = detailMaskRef.current;
    if (!featureSelection || !mask) return;
    mask.fill(0);
    const width = sourceDimensions?.w ?? 0;
    for (const span of featureSelection.spans) {
      for (let x = span.x0; x <= span.x1; x++) {
        const index = span.y * width + x;
        if (index >= 0 && index < mask.length) mask[index] = 1;
      }
    }
    setSelectedLabels(new Set());
    setDetailVersion((version) => version + 1);
  }, [featureSelection, sourceDimensions]);

  useEffect(() => {
    if (!targetGroupId && colorGroups.length > 0) setTargetGroupId(colorGroups[0].id);
    if (targetGroupId && !colorGroups.some((group) => group.id === targetGroupId)) {
      setTargetGroupId(colorGroups[0]?.id ?? '');
    }
  }, [colorGroups, targetGroupId]);

  // All selection state belongs to the current image, not the component
  // lifetime. Without this, labels from the previous image indexed into the
  // new region array and a paint tool stayed active for SVG (where it was
  // impossible to switch back to select).
  useEffect(() => {
    setSelectedLabels(new Set());
    setHoveredLabel(null);
    setSelectionTool('select');
    setMagnifierPos(null);
    detailMaskRef.current?.fill(0);
    setDetailVersion((version) => version + 1);
  }, [image, resetToken]);

  const clientToSource = useCallback((clientX: number, clientY: number) => {
    const container = containerRef.current;
    const dims = sourceDimensions;
    if (!container || !dims || dims.w <= 0 || dims.h <= 0) return null;
    const rect = container.getBoundingClientRect();
    const scale = Math.min(rect.width / dims.w, rect.height / dims.h);
    const offsetX = (rect.width - dims.w * scale) / 2;
    const offsetY = (rect.height - dims.h * scale) / 2;
    const x = Math.floor((clientX - rect.left - offsetX) / scale);
    const y = Math.floor((clientY - rect.top - offsetY) / scale);
    if (x < 0 || y < 0 || x >= dims.w || y >= dims.h) return null;
    return { x, y };
  }, [sourceDimensions]);

  const labelAt = useCallback((point: { x: number; y: number } | null): number => {
    const map = regionLabelMap;
    const dims = sourceDimensions;
    if (!map || !dims || !point) return 0;
    const index = point.y * dims.w + point.x;
    return index >= 0 && index < map.length ? map[index] : 0;
  }, [regionLabelMap, sourceDimensions]);

  const addLabels = useCallback((labels: Iterable<number>, remove = false) => {
    setSelectedLabels((previous) => {
      let next = previous;
      for (const label of labels) {
        if (label <= 0) continue;
        if (next === previous) next = new Set(previous);
        if (remove) next.delete(label);
        else next.add(label);
      }
      return next;
    });
  }, []);

  /** Collect whole regions whose pixels fall within a rough brush stroke. */
  const collectLabelsNear = useCallback((point: { x: number; y: number }) => {
    const found = new Set<number>();
    const map = regionLabelMap;
    const dims = sourceDimensions;
    if (!map || !dims) return found;
    const radius = Math.max(2, hitRadius);
    for (let dy = -radius; dy <= radius; dy += 2) {
      const y = point.y + dy;
      if (y < 0 || y >= dims.h) continue;
      for (let dx = -radius; dx <= radius; dx += 2) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const x = point.x + dx;
        if (x < 0 || x >= dims.w) continue;
        const label = map[y * dims.w + x];
        if (label > 0) found.add(label);
      }
    }
    return found;
  }, [hitRadius, regionLabelMap, sourceDimensions]);

  /** Detail brush: paint raw pixels, including pixels outside every region. */
  const paintDetail = useCallback((point: { x: number; y: number }, erase: boolean) => {
    const mask = detailMaskRef.current;
    const dims = sourceDimensions;
    if (!mask || !dims) return;
    const radius = Math.max(1, hitRadius);
    for (let dy = -radius; dy <= radius; dy++) {
      const y = point.y + dy;
      if (y < 0 || y >= dims.h) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const x = point.x + dx;
        if (x < 0 || x >= dims.w) continue;
        mask[y * dims.w + x] = erase ? 0 : 1;
      }
    }
    setDetailVersion((version) => version + 1);
  }, [hitRadius, sourceDimensions]);

  /**
   * Magic wand for leftover pixels: flood-fill across pixels that belong to
   * no region and are within the colour tolerance of the clicked pixel.
   */
  const collectUnassigned = useCallback((point: { x: number; y: number }) => {
    const mask = detailMaskRef.current;
    const map = regionLabelMap;
    const pixels = sourceData;
    const dims = sourceDimensions;
    if (!mask || !map || !pixels || !dims) return;
    const seed = point.y * dims.w + point.x;
    if (map[seed] !== 0) return;

    const seedOffset = seed * 4;
    const sr = pixels[seedOffset], sg = pixels[seedOffset + 1], sb = pixels[seedOffset + 2];
    const maxDistance = hitRadius * hitRadius * 40;
    const visited = new Uint8Array(map.length);
    const queue = new Int32Array(Math.min(map.length, 250_000));
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    visited[seed] = 1;

    const push = (index: number) => {
      if (tail >= queue.length || visited[index] || map[index] !== 0) return;
      visited[index] = 1;
      queue[tail++] = index;
    };

    while (head < tail) {
      const index = queue[head++];
      const offset = index * 4;
      if (perceptualDistSq(sr, sg, sb, pixels[offset], pixels[offset + 1], pixels[offset + 2]) > maxDistance) continue;
      mask[index] = 1;
      const x = index % dims.w;
      const y = (index / dims.w) | 0;
      if (x > 0) push(index - 1);
      if (x < dims.w - 1) push(index + 1);
      if (y > 0) push(index - dims.w);
      if (y < dims.h - 1) push(index + dims.w);
    }
    setDetailVersion((version) => version + 1);
  }, [hitRadius, regionLabelMap, sourceData, sourceDimensions]);

  const selectRegionByOrdinal = useCallback((ordinal: number, toggle: boolean) => {
    if (ordinal <= 0) return;
    setSelectedLabels((previous) => {
      if (!toggle) return new Set([ordinal]);
      const next = new Set(previous);
      if (next.has(ordinal)) next.delete(ordinal);
      else next.add(ordinal);
      return next;
    });
  }, []);

  const selectByColour = useCallback((hex: string) => {
    const rgb = hexToRgb(hex);
    const map = regionLabelMap;
    const pixels = sourceData;
    if (!rgb || !map || !pixels) return;
    const key = rgbaKey(rgb.r, rgb.g, rgb.b, 255);
    const found = new Set<number>();
    for (let i = 0; i < pixels.length; i++) {
      if (pixels[i] === key && map[i] > 0) found.add(map[i]);
    }
    setSelectedLabels(found);
  }, [regionLabelMap, sourceData]);

  const regionByLabel = useMemo(
    () => new Map(regions.map((region, index) => [region.label ?? index + 1, region])),
    [regions]
  );
  const regionOptions = useMemo(() => {
    if (regions.length <= 1000) return regions;
    return [...regions].sort((a, b) => b.pixelCount - a.pixelCount).slice(0, 1000);
  }, [regions]);

  const selectSimilar = useCallback(() => {
    const groupIds = new Set(
      [...selectedLabels].map((label) => regionByLabel.get(label)?.colorGroupId).filter(Boolean)
    );
    if (groupIds.size === 0) return;
    const next = new Set<number>();
    for (const [label, region] of regionByLabel) {
      if (groupIds.has(region.colorGroupId)) next.add(label);
    }
    setSelectedLabels(next);
  }, [regionByLabel, selectedLabels]);

  const selectedRegions = useMemo(
    () => [...selectedLabels].map((label) => regionByLabel.get(label)).filter((region): region is PixelRegion => Boolean(region)),
    [selectedLabels, regionByLabel]
  );
  const detailMask = detailMaskRef.current;
  const detailPixelCount = useMemo(() => {
    if (!detailMask) return 0;
    let count = 0;
    for (let i = 0; i < detailMask.length; i++) {
      if (!detailMask[i]) continue;
      const label = regionLabelMap?.[i] ?? 0;
      if (label > 0 && selectedLabels.has(label)) continue;
      count++;
    }
    return count;
    // detailVersion is the invalidation signal for the mutable mask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailVersion, detailMask, regionLabelMap, selectedLabels]);
  const selectionCount = selectedRegions.reduce((sum, region) => sum + region.pixelCount, 0) + detailPixelCount;
  const hoveredRegion = hoveredLabel && hoveredLabel > 0 ? regionByLabel.get(hoveredLabel) : undefined;
  const hoveredFeature = hoveredFeatureId
    ? features.find((feature) => feature.id === hoveredFeatureId)
    : undefined;

  const sampleSelectionColors = useCallback((spans: RleSpan[]): ColorInstance[] => {
    const pixels = sourceData;
    const dims = sourceDimensions;
    if (!pixels || !dims) return [];
    const visited = new Uint8Array(dims.w * dims.h);
    // packed colour -> { count, first pixel index } (the index is needed to
    // read the actual RGB bytes; the packed value itself is not an offset).
    const counts = new Map<number, { count: number; index: number }>();
    for (const span of spans) {
      for (let x = span.x0; x <= span.x1; x++) {
        const index = span.y * dims.w + x;
        if (index < 0 || index >= visited.length || visited[index]) continue;
        visited[index] = 1;
        const key = pixels[index];
        const existing = counts.get(key);
        if (existing) existing.count++;
        else counts.set(key, { count: 1, index });
      }
    }
    const bytes = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    return [...counts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 24)
      .map(([, { count, index }]) => {
        const offset = index * 4;
        const r = bytes[offset], g = bytes[offset + 1], b = bytes[offset + 2];
        return { hex: rgbToHex(r, g, b), rgb: { r, g, b }, count };
      });
  }, [sourceData, sourceDimensions]);

  const buildSelection = useCallback((): ShapeSelection | null => {
    const dims = sourceDimensions;
    if (selectionCount === 0 || !dims) return null;
    const spans = selectedRegions.flatMap((region) => region.spans);

    if (detailMask) {
      for (let y = 0; y < dims.h; y++) {
        const row = y * dims.w;
        let x = 0;
        while (x < dims.w) {
          if (!detailMask[row + x]) { x++; continue; }
          const x0 = x;
          while (x < dims.w && detailMask[row + x]) x++;
          spans.push({ y, x0, x1: x - 1 });
        }
      }
    }

    const seen = new Set<string>();
    const unique = spans
      .filter((span) => {
        const key = `${span.y}:${span.x0}:${span.x1}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.y - b.y || a.x0 - b.x0);

    return {
      spans: unique,
      pixelCount: selectionCount,
      sourceWidth: dims.w,
      sourceHeight: dims.h,
      sourceRegionIds: selectedRegions.map((region) => region.id),
      samples: sampleSelectionColors(unique),
    };
  }, [detailMask, sampleSelectionColors, selectedRegions, selectionCount, sourceDimensions]);

  const clearSelection = () => {
    setSelectedLabels(new Set());
    if (detailMaskRef.current) detailMaskRef.current.fill(0);
    setDetailVersion((version) => version + 1);
  };

  const commitSelection = (action: 'assign' | 'new') => {
    const selection = buildSelection();
    if (!selection || !targetGroupId) return;
    onCommitSelection(selection, action, targetGroupId);
    clearSelection();
  };

  const handlePointerDown = (event: React.PointerEvent) => {
    if (selectionTool === 'pan' || activeTab !== 'original' || isSvg) return;
    const point = clientToSource(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawingRef.current = true;
    if (selectionTool === 'select') {
      selectRegionByOrdinal(labelAt(point), event.shiftKey || event.altKey);
    } else if (selectionTool === 'brush') {
      addLabels(collectLabelsNear(point));
    } else if (selectionTool === 'detail') {
      paintDetail(point, false);
    } else if (selectionTool === 'unassigned') {
      collectUnassigned(point);
    } else if (selectionTool === 'eraser') {
      addLabels(collectLabelsNear(point), true);
      paintDetail(point, true);
    }
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (selectionTool === 'pan' || activeTab !== 'original' || isSvg) return;
    const point = clientToSource(event.clientX, event.clientY);
    setHoveredLabel(point ? labelAt(point) : null);
    if (!drawingRef.current || !point) return;
    if (selectionTool === 'brush') addLabels(collectLabelsNear(point));
    else if (selectionTool === 'detail') paintDetail(point, false);
    else if (selectionTool === 'unassigned') collectUnassigned(point);
    else if (selectionTool === 'eraser') {
      addLabels(collectLabelsNear(point), true);
      paintDetail(point, true);
    }
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    drawingRef.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const isHighlightActive = (hoveredColor || hoveredGroupId || mobileViewTarget) && activeTab === 'original' && !isSvg;
  const isSelectionActive = selectionTool !== 'pan' && activeTab === 'original' && !isSvg;

  return (
    <div className="flex flex-col gap-control md:gap-1.5 w-full h-auto md:h-full min-h-0">
      <div className="flex items-center justify-between px-1 pt-1 pb-2 md:pb-1.5 border-b border-ink/5">
        <div className="flex bg-panel p-1 rounded-xl gap-tight">
          <button
            onClick={() => setActiveTab('original')}
            className={`px-3 md:px-4 py-1.5 rounded-lg text-xs font-bold uppercase transition-all ${activeTab === 'original' ? 'bg-white text-ink shadow-sm' : 'text-ink hover:bg-black/5'}`}
          >
            Original
          </button>
          <button
            onClick={() => setActiveTab('processed')}
            disabled={!processedImage}
            className={`px-3 md:px-4 py-1.5 rounded-lg text-xs font-bold uppercase transition-all ${activeTab === 'processed' ? 'bg-white text-ink shadow-sm' : 'text-ink hover:bg-black/5 disabled:opacity-30'}`}
          >
            Processed
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right font-mono text-xs leading-tight">
            <div className="text-slate-400 font-bold tracking-tight mb-0.5 text-2xs">FILE SIZE</div>
            <div className="flex items-center justify-end gap-control">
              <span className="font-semibold">{formatSize(originalSize)}</span>
              {processedSize > 0 && (
                <>
                  <i className="fa-solid fa-arrow-right text-xs text-accent"></i>
                  <span className="text-accent font-bold">{formatSize(processedSize)}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {image && !isSvg && (
        <div
          className={`flex flex-col gap-1.5 px-1 py-1 md:py-1.5 border-b border-ink/5 transition-opacity ${activeTab === 'processed' ? 'opacity-40 pointer-events-none' : ''}`}
          data-testid="selection-toolbar"
          data-selection-tool={selectionTool}
        >
          <div className="flex flex-wrap items-center gap-1 md:gap-2">
            <span className="text-2xs font-bold uppercase tracking-widest text-slate-400">Parts</span>
            <button
              data-testid="adjust-help-toggle"
              aria-label="How parts work"
              title="How parts work"
              onClick={() => setShowAdjustHelp((value) => !value)}
              className={`w-6 h-6 rounded-full border text-2xs font-bold ${showAdjustHelp ? 'bg-ink text-white border-ink' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'}`}
            >
              ?
            </button>
            <div className="flex bg-panel p-0.5 rounded-lg gap-0.5">
              {([
                ['select', 'Click a whole detected part', 'fa-hand-pointer'],
                ['pan', 'Move / inspect', 'fa-arrows-up-down-left-right'],
              ] as const).map(([value, label, icon]) => (
                <button
                  key={value}
                  data-testid={`selection-tool-${value}`}
                  title={label}
                  aria-label={label}
                  aria-pressed={selectionTool === value}
                  onClick={() => {
                    setSelectionTool(value);
                    if (value !== 'pan') setMagnifierPos(null);
                  }}
                  className={`px-2 py-1.5 rounded-md text-xs transition-all ${selectionTool === value ? 'bg-white text-ink shadow-sm' : 'text-slate-500 hover:bg-black/5'}`}
                >
                  <i className={`fa-solid ${icon}`}></i>
                </button>
              ))}
            </div>
            <button
              data-testid="selection-advanced-toggle"
              aria-expanded={showAdvanced}
              onClick={() => {
                const next = !showAdvanced;
                setShowAdvanced(next);
                if (!next && selectionTool !== 'select' && selectionTool !== 'pan') {
                  setSelectionTool('select');
                }
              }}
              className={`px-2 py-1.5 rounded-lg border text-2xs font-bold uppercase tracking-widest transition-all ${showAdvanced ? 'bg-ink text-white border-ink' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400'}`}
            >
              <i className="fa-solid fa-sliders mr-1"></i>
              Correct
            </button>

            {selectionCount === 0 && (
              <span className="text-2xs text-slate-400 leading-tight">
                Click a part to select it. Shift-click adds more.
              </span>
            )}

            {selectionCount > 0 && (
              <div className="flex flex-wrap items-center gap-1 md:gap-1.5 md:ml-auto">
                <span data-testid="selection-count" className="font-mono text-2xs text-accent font-bold">
                  {selectionCount.toLocaleString()} px · {selectedRegions.length} {selectedRegions.length === 1 ? 'part' : 'parts'}
                </span>
                <button
                  data-testid="selection-similar"
                  onClick={selectSimilar}
                  title="Add every part in the same colour group"
                  className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-2xs font-bold uppercase tracking-widest hover:bg-black/5"
                >
                  Similar
                </button>
                <select
                  data-testid="selection-group"
                  aria-label="Target group for selection"
                  value={targetGroupId}
                  onChange={(event) => setTargetGroupId(event.target.value)}
                  className="border border-slate-200 rounded-md py-1 px-2 text-xs max-w-[190px]"
                >
                  {colorGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.id.replace(/^group-/, '#')} · {group.featureIds?.length ?? 0} part{(group.featureIds?.length ?? 0) === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
                <button
                  data-testid="selection-assign"
                  onClick={() => commitSelection('assign')}
                  disabled={!targetGroupId}
                  className="px-3 py-1.5 rounded-lg bg-ink text-white text-2xs font-bold uppercase tracking-widest disabled:opacity-30"
                >
                  Assign
                </button>
                <button
                  data-testid="selection-new-group"
                  onClick={() => commitSelection('new')}
                  className="px-3 py-1.5 rounded-lg bg-accent text-white text-2xs font-bold uppercase tracking-widest"
                >
                  New group
                </button>
                <button
                  data-testid="selection-clear"
                  onClick={clearSelection}
                  className="px-2 py-1.5 rounded-lg text-slate-500 text-2xs font-bold uppercase tracking-widest hover:bg-black/5"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            )}

            {hoveredRegion && selectionTool !== 'pan' && (
              <span data-testid="hovered-region" className="font-mono text-2xs text-slate-500">
                Hover: {hoveredRegion.id.startsWith('region-feature-') ? `Part ${hoveredRegion.id.slice('region-feature-'.length)}` : 'Custom part'} · {hoveredRegion.pixelCount.toLocaleString()} px
              </span>
            )}
          </div>

          {showAdvanced && (
            <div
              data-testid="selection-advanced"
              className="flex flex-wrap items-center gap-1 md:gap-2 rounded-lg bg-panel/60 p-1.5"
            >
              <div className="flex bg-white p-0.5 rounded-lg gap-0.5">
                {([
                  ['brush', 'Brush over parts', 'fa-paintbrush'],
                  ['detail', 'Paint individual pixels (including unassigned ones)', 'fa-pen'],
                  ['unassigned', 'Select unassigned pixels under cursor', 'fa-wand-magic-sparkles'],
                  ['eraser', 'Erase from selection', 'fa-eraser'],
                ] as const).map(([value, label, icon]) => (
                  <button
                    key={value}
                    data-testid={`selection-tool-${value}`}
                    title={label}
                    aria-label={label}
                    aria-pressed={selectionTool === value}
                    onClick={() => {
                      setSelectionTool(value);
                      setMagnifierPos(null);
                    }}
                    className={`px-2 py-1.5 rounded-md text-xs transition-all ${selectionTool === value ? 'bg-ink text-white shadow-sm' : 'text-slate-500 hover:bg-black/5'}`}
                  >
                    <i className={`fa-solid ${icon}`}></i>
                  </button>
                ))}
              </div>
              <label
                className="flex items-center gap-1 text-2xs font-bold uppercase tracking-wide text-slate-500"
                title={selectionTool === 'unassigned'
                  ? 'How similar a leftover pixel must be to the clicked one for the wand to spread.'
                  : selectionTool === 'detail'
                    ? 'Radius of the pixel brush.'
                    : 'How far a stroke reaches to find a part.'}
              >
                {selectionTool === 'unassigned' ? 'Colour match'
                  : selectionTool === 'detail' ? 'Brush size'
                    : 'Hit radius'}
                <input
                  data-testid="brush-size"
                  type="number"
                  min={2}
                  max={32}
                  value={hitRadius}
                  onChange={(event) => setHitRadius(Math.max(2, Math.min(32, Number(event.target.value) || 2)))}
                  className="w-12 border border-slate-200 rounded-md text-center py-1 text-xs"
                />
              </label>
              <span data-testid="tolerance-hint" className="hidden md:inline text-2xs text-slate-400 max-w-[190px] leading-tight">
                {selectionTool === 'unassigned'
                  ? 'Higher = spreads through more varied texture'
                  : selectionTool === 'detail'
                    ? 'Bigger circle of raw pixels per stroke'
                    : 'Bigger = easier to catch thin parts'}
              </span>
              {regions.length > 0 && (
                <select
                  data-testid="region-picker"
                  aria-label="Select a detected part"
                  defaultValue=""
                  onChange={(event) => {
                    const region = regions.find((candidate) => candidate.id === event.target.value);
                    const index = region ? regions.indexOf(region) : -1;
                    if (index >= 0) selectRegionByOrdinal(region!.label ?? index + 1, false);
                  }}
                  className="border border-slate-200 rounded-md py-1 px-2 text-xs max-w-[220px]"
                >
                  <option value="">{regions.length} parts — go to…</option>
                  {regionOptions.map((region) => (
                    <option key={region.id} value={region.id}>
                      {region.id.replace(/^region-/, '')} · {region.colorGroupId.replace(/^group-/, '#')} · {region.pixelCount}px
                    </option>
                  ))}
                  {regionOptions.length < regions.length && (
                    <option value="" disabled>… {regions.length - regionOptions.length} more (sorted by size)</option>
                  )}
                </select>
              )}
              <span className="text-2xs text-slate-400 leading-tight">
                Only needed when auto-detection misses a part.
              </span>
            </div>
          )}
        </div>
      )}

      {showAdjustHelp && (
        <div data-testid="adjust-help" className="mx-1 mb-2 p-3 rounded-xl border border-slate-200 bg-white text-2xs text-slate-600 leading-relaxed shadow-sm">
          <p className="font-bold uppercase tracking-widest text-ink mb-1">How parts work</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li><b>Click a part</b> on the image. A whole detected area such as the hair, face or a shirt is selected. <b>Shift-click</b> adds more parts.</li>
            <li><b>New group</b> gives the selected parts their own colour; or choose a group and press <b>Assign</b> to merge them into it.</li>
            <li><b>Similar</b> adds every part that shares the colour group. Press <b>Apply</b> when done.</li>
          </ol>
          <p className="mt-1.5 text-slate-500">Open <b>Correct</b> only when auto-detection missed something: brush, detail, unassigned and eraser edit the selection by hand.</p>
        </div>
      )}

      <div
        ref={parentRef}
        className="relative flex-1 min-h-[150px] md:min-h-[400px] overflow-y-auto md:overflow-hidden group flex p-0 md:p-4 bg-dots"
      >
        {!image ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center opacity-10">
            <i className="fa-solid fa-flag text-6xl mb-6"></i>
            <h3 className="tracking-widest text-base uppercase font-bold">Waiting for source</h3>
          </div>
        ) : (
          <div className="w-full min-h-full flex">
            <div
              ref={containerRef}
              className="relative shadow-sm transition-all duration-75 ease-linear m-auto"
              style={{
                width: layoutDims?.width,
                height: layoutDims?.height,
                cursor: isSelectionActive ? 'crosshair' : undefined,
                touchAction: isSelectionActive ? 'none' : undefined,
              }}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* Layer 1: Base Canvas (Visible) */}
              <canvas
                ref={canvasRef}
                data-testid="image-canvas"
                onClick={() => {
                  if (selectionTool !== 'pan') return;
                  if (magnifierPos) setMagnifierPos((p) => p ? { ...p, locked: !p.locked } : null);
                }}
                className={`w-full h-full object-contain ${activeTab === 'original' && !isSvg ? 'block' : 'hidden'} cursor-crosshair relative z-0`}
              />

              {/* Images for fallback/processed tabs */}
              {image && isSvg && activeTab === 'original' && (
                <img
                  src={image}
                  onClick={() => {
                  if (selectionTool !== 'pan') return;
                  if (magnifierPos) setMagnifierPos((p) => p ? { ...p, locked: !p.locked } : null);
                }}
                  alt="Original"
                  className="w-full h-full object-contain cursor-crosshair relative z-0"
                />
              )}
              {processedImage && activeTab === 'processed' && (
                <img
                  src={processedImage}
                  onClick={() => {
                  if (selectionTool !== 'pan') return;
                  if (magnifierPos) setMagnifierPos((p) => p ? { ...p, locked: !p.locked } : null);
                }}
                  alt="Cleaned"
                  className="w-full h-full object-contain cursor-crosshair relative z-0"
                />
              )}

              {/* Layer 2: Highlight Overlay (Handles dynamic color contrast) */}
              {isHighlightActive && sourceData && highlightMasks && (
                <HighlightOverlay
                  sourceData={sourceData}
                  masks={highlightMasks}
                  width={sourceDimensions?.w || 0}
                  height={sourceDimensions?.h || 0}
                  hoveredColor={hoveredColor}
                  hoveredGroupId={hoveredGroupId}
                  colorGroups={colorGroups}
                  mobileViewTarget={mobileViewTarget}
                />
              )}

              {/* Layer 2b: Structure-aware selection overlay */}
              {sourceDimensions && (selectionCount > 0 || hoveredRegion || hoveredFeature) && (
                <SelectionOverlay
                  regions={selectedRegions}
                  hoveredRegion={hoveredRegion}
                  hoveredFeature={hoveredFeature}
                  detailMask={detailMask}
                  detailVersion={detailVersion}
                  width={sourceDimensions.w}
                  height={sourceDimensions.h}
                />
              )}

              {/* Layer 3: Pixel Art Grid Overlay */}
              {pixelArtConfig.enabled
                && pixelArtConfig.showGrid
                && activeTab === 'original'
                && activeImageDims
                && activeImageDims.width > 0
                && activeImageDims.height > 0
                && layoutDims?.width
                && layoutDims?.height
                && (
                  <GridOverlay
                    width={layoutDims.width}
                    height={layoutDims.height}
                    imageWidth={activeImageDims.width}
                    imageHeight={activeImageDims.height}
                    config={pixelArtConfig}
                  />
                )}

              {/* Floating Dismiss Button */}
              {mobileViewTarget && (
                <button
                  onClick={onClearMobileView}
                  className="md:hidden absolute top-4 right-4 z-[60] bg-white/80 backdrop-blur-sm shadow-xl border border-black/10 text-black px-3 py-1.5 rounded-full font-bold text-2xs uppercase tracking-wider flex items-center gap-control hover:bg-black hover:text-white transition-all active:scale-95 animate-in"
                >
                  <i className="fa-solid fa-eye-slash"></i>
                  <span>Clear</span>
                </button>
              )}
            </div>

            {magnifierPos && magnifierCoords && (
              <div
                data-testid="magnifier"
                className={`pointer-events-auto border-4 border-white rounded-full shadow-2xl overflow-hidden bg-white transition-all ${magnifierPos.locked ? 'ring-4 ring-accent scale-105' : ''}`}
                style={{
                  position: 'fixed',
                  top: `${magnifierCoords.top}px`,
                  left: `${magnifierCoords.left}px`,
                  width: `${MAGNIFIER_SIZE}px`,
                  height: `${MAGNIFIER_SIZE}px`,
                  zIndex: 150
                }}
              >
                <div className="absolute inset-0" style={{
                  backgroundImage: `url(${activeTab === 'original' ? image : processedImage})`,
                  backgroundRepeat: 'no-repeat',
                  backgroundSize: getMagnifierBackgroundSize(),
                  backgroundPosition: getMagnifierBackgroundPosition(),
                  imageRendering: 'pixelated'
                }} />

                <div className="absolute inset-0 pointer-events-none opacity-[0.05]" style={{
                  backgroundImage: `linear-gradient(to right, #333 1px, transparent 1px), linear-gradient(to bottom, #333 1px, transparent 1px)`,
                  backgroundSize: `${VISUAL_PIXEL_SIZE}px ${VISUAL_PIXEL_SIZE}px`,
                  backgroundPosition: `${(MAGNIFIER_SIZE / 2) - (VISUAL_PIXEL_SIZE / 2)}px ${(MAGNIFIER_SIZE / 2) - (VISUAL_PIXEL_SIZE / 2)}px`
                }} />

                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="border-2 border-accent rounded-none shadow-[0_0_0_999px_rgba(255,255,255,0.1)]" style={{ width: `${VISUAL_PIXEL_SIZE}px`, height: `${VISUAL_PIXEL_SIZE}px` }} />
                </div>

                {magnifierPos.locked && (
                  <>
                    <button
                      onClick={(e: React.MouseEvent) => { e.stopPropagation(); setMagnifierPos(null); }}
                      className="absolute top-3 right-1/2 translate-x-1/2 w-8 h-8 bg-ink text-white rounded-full flex items-center justify-center shadow-lg active:scale-90 transition-transform"
                    >
                      <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                    <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-control bg-white/90 backdrop-blur-md px-4 py-2 rounded-full border border-black/10 shadow-xl">
                      <div className="w-4 h-4 rounded-full border border-black/10 shadow-inner" style={{ backgroundColor: magnifierPos.hex }} />
                      <span className="text-sm font-bold font-mono text-ink">{magnifierPos.hex.toUpperCase()}</span>
                      <button
                        onClick={(e: React.MouseEvent) => { e.stopPropagation(); handleAdd(); }}
                        className="ml-1 text-accent hover:opacity-70 transition-opacity"
                        title="Sample"
                      >
                        <i className="fa-solid fa-plus-circle text-lg"></i>
                      </button>
                      {activeTab === 'original' && !isSvg && (
                        <button
                          data-testid="magnifier-select-color"
                          onClick={(e: React.MouseEvent) => { e.stopPropagation(); selectByColour(magnifierPos.hex); }}
                          className="ml-1 text-sky-600 hover:opacity-70 transition-opacity"
                          title="Select all pixels of this colour"
                          aria-label="Select all pixels of this colour"
                        >
                          <i className="fa-solid fa-object-group text-lg"></i>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// --- OPTIMIZED OVERLAY COMPONENT ---
interface HighlightOverlayProps {
  sourceData: Uint32Array;
  masks: HighlightMasks;
  width: number;
  height: number;
  hoveredColor: string | null;
  hoveredGroupId: string | null;
  colorGroups: ColorGroup[];
  mobileViewTarget: { id: string, type: 'group' | 'color' } | null;
}

const HighlightOverlay: React.FC<HighlightOverlayProps> = ({
  sourceData, masks, width, height, hoveredColor, hoveredGroupId, colorGroups, mobileViewTarget
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageDataRef = useRef<ImageData | null>(null);
  const [matchedCount, setMatchedCount] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      imageDataRef.current = null;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const activeColor = mobileViewTarget?.type === 'color' ? mobileViewTarget.id : hoveredColor;
    const activeGroup = mobileViewTarget?.type === 'group' ? mobileViewTarget.id : hoveredGroupId;

    let targetKey: number | undefined;
    let groupIndex: number | undefined;
    let totalR = 0;
    let totalG = 0;
    let totalB = 0;
    let count = 0;

    const addColor = (hex: string) => {
      const rgb = hexToRgb(hex);
      if (!rgb) return;
      totalR += rgb.r;
      totalG += rgb.g;
      totalB += rgb.b;
      count++;
    };

    if (activeColor) {
      const rgb = hexToRgb(activeColor);
      if (!rgb) return;
      targetKey = rgbaKey(rgb.r, rgb.g, rgb.b);
      groupIndex = masks.colorToGroup.get(targetKey);
      addColor(activeColor);
    } else if (activeGroup) {
      groupIndex = colorGroups.findIndex((group) => group.id === activeGroup);
      if (groupIndex < 0) return;
      colorGroups[groupIndex].members.forEach((member) => addColor(member.hex));
    } else {
      return;
    }

    if (count === 0) {
      ctx.clearRect(0, 0, width, height);
      setMatchedCount(0);
      return;
    }

    const hsl = rgbToHsl(totalR / count, totalG / count, totalB / count);
    let overlayH: number;
    let overlayS: number;
    let overlayL: number;

    if (hsl.s < 15) {
      if (hsl.l > 50) {
        overlayH = 220;
        overlayS = 20;
        overlayL = 20;
      } else {
        overlayH = 45;
        overlayS = 20;
        overlayL = 85;
      }
    } else {
      overlayH = (hsl.h + 180) % 360;
      overlayS = 25;
      overlayL = hsl.l > 50 ? 20 : 85;
    }

    const overlayRgb = hslToRgb(overlayH, overlayS, overlayL);
    const fillColorInt = rgbaKey(overlayRgb.r, overlayRgb.g, overlayRgb.b, 200);

    let imageData = imageDataRef.current;
    if (!imageData || imageData.width !== width || imageData.height !== height) {
      imageData = ctx.createImageData(width, height);
      imageDataRef.current = imageData;
    }
    const output32 = new Uint32Array(imageData.data.buffer);
    output32.fill(fillColorInt);

    // Group masks are precomputed once per image/group change. A hover only
    // walks the matching pixels, never the full image.
    const indices = groupIndex !== undefined ? masks.groupIndices[groupIndex] : undefined;
    let matchCount = 0;

    if (indices) {
      if (targetKey !== undefined) {
        for (let i = 0; i < indices.length; i++) {
          const index = indices[i];
          if (sourceData[index] === targetKey) {
            output32[index] = 0;
            matchCount++;
          }
        }
      } else {
        for (let i = 0; i < indices.length; i++) {
          output32[indices[i]] = 0;
          matchCount++;
        }
      }
    } else if (targetKey !== undefined) {
      // A color not present in the significant groups: rare fallback.
      for (let i = 0; i < sourceData.length; i++) {
        if (sourceData[i] === targetKey) {
          output32[i] = 0;
          matchCount++;
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
    setMatchedCount(matchCount);
  }, [sourceData, masks, width, height, hoveredColor, hoveredGroupId, colorGroups, mobileViewTarget]);

  const showZoomHint = matchedCount > 0 && matchedCount < (width * height * 0.001);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none z-20"
      />
      {showZoomHint && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-accent text-white px-3 py-1.5 rounded-full text-2xs font-bold uppercase tracking-wide shadow-lg z-30 flex items-center gap-control animate-pulse-fast">
          <i className="fa-solid fa-search-plus"></i>
          <span>Small area - {matchedCount} pixels</span>
        </div>
      )}
    </>
  );
};

interface SelectionOverlayProps {
  regions: PixelRegion[];
  hoveredRegion?: PixelRegion;
  hoveredFeature?: ImageFeature;
  detailMask: Uint8Array | null;
  detailVersion: number;
  width: number;
  height: number;
}

const SelectionOverlay: React.FC<SelectionOverlayProps> = ({ regions, hoveredRegion, hoveredFeature, detailMask, detailVersion, width, height }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    const paint = (region: PixelRegion | undefined, color: string) => {
      if (!region) return;
      ctx.fillStyle = color;
      let drawn = 0;
      for (const span of region.spans) {
        if (drawn++ > 20000) break;
        ctx.fillRect(span.x0, span.y, span.x1 - span.x0 + 1, 1);
      }
    };

    // Hover is drawn first so a selected shape keeps the stronger highlight.
    paint(hoveredRegion, 'rgba(34, 211, 238, 0.18)');
    if (hoveredFeature) {
      ctx.fillStyle = 'rgba(255, 220, 80, 0.35)';
      let drawn = 0;
      for (const span of hoveredFeature.spans) {
        if (drawn++ > 20000) break;
        ctx.fillRect(span.x0, span.y, span.x1 - span.x0 + 1, 1);
      }
    }
    for (const region of regions) paint(region, 'rgba(34, 211, 238, 0.43)');

    if (detailMask) {
      ctx.fillStyle = 'rgba(255, 190, 30, 0.59)';
      for (let y = 0; y < height; y++) {
        const row = y * width;
        let x = 0;
        while (x < width) {
          if (!detailMask[row + x]) { x++; continue; }
          const x0 = x;
          while (x < width && detailMask[row + x]) x++;
          ctx.fillRect(x0, y, x - x0, 1);
        }
      }
    }
  }, [regions, hoveredRegion, hoveredFeature, detailMask, width, height, detailVersion]);

  return (
    <canvas
      data-testid="selection-overlay"
      ref={canvasRef}
      className="absolute inset-0 w-full h-full object-contain pointer-events-none z-30"
    />
  );
};

interface GridOverlayProps {
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  config: PixelArtConfig;
}

const GridOverlay: React.FC<GridOverlayProps> = ({ width, height, imageWidth, imageHeight, config }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // High DPI fix
    const dpr = window.devicePixelRatio || 1;
    // Align canvas size to physical pixels for sharpness
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    // Reset transform for drawing
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Calculate grid cell size in screen pixels
    const scaleX = width / imageWidth;
    const scaleY = height / imageHeight;

    const stepX = config.pixelWidth * scaleX;
    const stepY = config.pixelHeight * scaleY;

    // Minimum visual size threshold to prevent moire/mess
    if (stepX < 4 || stepY < 4) return;

    const startOffsetX = (config.offsetX * scaleX) % stepX;
    const startOffsetY = (config.offsetY * scaleY) % stepY;

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)'; // Subtle dark lines
    ctx.lineWidth = 1 / dpr; // True 1px line regardless of scale

    // Draw verticals
    for (let x = startOffsetX; x <= width; x += stepX) {
      const xPos = Math.floor(x * dpr) / dpr + (0.5 / dpr);
      if (xPos < width) {
        ctx.moveTo(xPos, 0);
        ctx.lineTo(xPos, height);
      }
    }

    // Draw horizontals
    for (let y = startOffsetY; y <= height; y += stepY) {
      const yPos = Math.floor(y * dpr) / dpr + (0.5 / dpr);
      if (yPos < height) {
        ctx.moveTo(0, yPos);
        ctx.lineTo(width, yPos);
      }
    }

    ctx.stroke();

  }, [width, height, imageWidth, imageHeight, config]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="absolute inset-0 pointer-events-none z-10"
    />
  );
};