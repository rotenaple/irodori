import React, { useEffect, useMemo, useRef } from 'react';
import type { ColorGroup, ImageFeature, PixelRegion, RleSpan } from '../../types';

interface HoverPreviewProps {
  image: string | null;
  hoveredGroupId: string | null;
  hoveredFeatureId: string | null;
  colorGroups: ColorGroup[];
  features: ImageFeature[];
  regions: PixelRegion[];
}

interface PreviewShape {
  spans: RleSpan[];
  bbox: { x0: number; y0: number; x1: number; y1: number };
  label: string;
  hex: string;
}

const thumbSourceCache = new Map<string, HTMLCanvasElement>();
function getSource(image: string): HTMLCanvasElement | null {
  const cached = thumbSourceCache.get(image);
  if (cached) return cached;
  if (thumbSourceCache.size > 4) thumbSourceCache.clear();
  const canvas = document.createElement('canvas');
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 320 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = image;
  thumbSourceCache.set(image, canvas);
  return canvas;
}

const Thumb: React.FC<{ shape: PreviewShape; image: string; sourceWidth: number; sourceHeight: number }> = React.memo(({ shape, image, sourceWidth, sourceHeight }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    let attempts = 0;
    const draw = () => {
      const source = getSource(image);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!source || !source.width || !canvas || !ctx) {
        if (attempts++ < 120) frame = requestAnimationFrame(draw);
        return;
      }
      const size = 96;
      canvas.width = size;
      canvas.height = size;
      const bw = Math.max(1, shape.bbox.x1 - shape.bbox.x0 + 1);
      const bh = Math.max(1, shape.bbox.y1 - shape.bbox.y0 + 1);
      const scale = Math.min(size / bw, size / bh) * 0.92;
      const ox = (size - bw * scale) / 2;
      const oy = (size - bh * scale) / 2;
      const rx = source.width / sourceWidth;
      const ry = source.height / sourceHeight;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, shape.bbox.x0 * rx, shape.bbox.y0 * ry, bw * rx, bh * ry, ox, oy, bw * scale, bh * scale);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.35)';
      let drawn = 0;
      for (const span of shape.spans) {
        if (drawn++ > 5000) break;
        ctx.fillRect(
          ox + (span.x0 - shape.bbox.x0) * scale,
          oy + (span.y - shape.bbox.y0) * scale,
          Math.max(1, (span.x1 - span.x0 + 1) * scale),
          Math.max(1, scale)
        );
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [shape, image, sourceWidth, sourceHeight]);
  return <canvas ref={canvasRef} className="w-24 h-24 rounded-lg border border-slate-200" />;
});

/**
 * Small preview shown on the edit tab when hovering a colour group or part in
 * the left bar, so the user can see what they are about to change without
 * switching to the preview tab.
 */
export const HoverPreview: React.FC<HoverPreviewProps> = ({
  image, hoveredGroupId, hoveredFeatureId, colorGroups, features, regions,
}) => {
  const sourceWidth = features[0]?.sourceWidth ?? 1;
  const sourceHeight = features[0]?.sourceHeight ?? 1;

  const shape = useMemo<PreviewShape | null>(() => {
    if (hoveredFeatureId) {
      const feature = features.find((candidate) => candidate.id === hoveredFeatureId);
      if (feature) {
        return {
          spans: feature.spans,
          bbox: feature.bbox,
          label: `${feature.id} · ${feature.pixelCount.toLocaleString()} px`,
          hex: feature.meanHex,
        };
      }
    }
    if (hoveredGroupId) {
      const group = colorGroups.find((candidate) => candidate.id === hoveredGroupId);
      if (!group) return null;
      const owned = new Set(group.featureIds ?? []);
      const memberHexes = new Set(group.members.map((member) => member.hex.toLowerCase()));
      const groupFeatures = features.filter((feature) =>
        owned.has(feature.id)
        || (!owned.size && (feature.groupId === group.id || memberHexes.has(feature.meanHex.toLowerCase()))));
      const groupRegions = regions.filter((region) => region.colorGroupId === group.id);
      let spans = groupFeatures.flatMap((feature) => feature.spans);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const feature of groupFeatures) {
        if (feature.bbox.x0 < x0) x0 = feature.bbox.x0;
        if (feature.bbox.y0 < y0) y0 = feature.bbox.y0;
        if (feature.bbox.x1 > x1) x1 = feature.bbox.x1;
        if (feature.bbox.y1 > y1) y1 = feature.bbox.y1;
      }
      if (spans.length === 0 && groupRegions.length > 0) {
        // A group created from a shape has regions but no detected feature.
        spans = groupRegions.flatMap((region) => region.spans);
        for (const region of groupRegions) {
          if (region.bbox.x0 < x0) x0 = region.bbox.x0;
          if (region.bbox.y0 < y0) y0 = region.bbox.y0;
          if (region.bbox.x1 > x1) x1 = region.bbox.x1;
          if (region.bbox.y1 > y1) y1 = region.bbox.y1;
        }
      }
      if (spans.length === 0) return null;
      const pixels = groupRegions.reduce((sum, region) => sum + region.pixelCount, 0);
      return {
        spans,
        bbox: { x0, y0, x1, y1 },
        label: `${group.id} · ${pixels.toLocaleString()} px`,
        hex: group.representativeHex ?? group.members[0]?.hex ?? '#888888',
      };
    }
    return null;
  }, [hoveredFeatureId, hoveredGroupId, features, colorGroups, regions]);

  if (!image || !shape) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 z-40 p-2 rounded-xl border border-slate-200 bg-white shadow-lg flex items-center gap-2 pointer-events-none" data-testid="hover-preview">
      <Thumb shape={shape} image={image} sourceWidth={sourceWidth} sourceHeight={sourceHeight} />
      <div className="min-w-0">
        <div className="text-2xs font-bold uppercase tracking-widest text-slate-400 mb-1">Hovering</div>
        <div className="text-xs font-semibold text-ink truncate">{shape.label}</div>
        <div className="flex items-center gap-1 mt-1 text-2xs text-slate-500">
          <span className="w-3 h-3 rounded-full border border-black/10" style={{ backgroundColor: shape.hex }} />
          {shape.hex}
        </div>
      </div>
    </div>
  );
};
