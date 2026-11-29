/// <reference lib="webworker" />

import type { AnalysisWorkerMessage, AnalysisWorkerResponse } from './types';
import { analyzeImageData, detectTransparency } from './utils/imageAnalysis';
import { extractRegions } from './utils/processing/regions';
import { addRemnantFeatures, extractFeatures } from './utils/processing/features';
import { extractColorGroupsAuto, hexToRgb } from './utils/colorUtils';
import { perceptualDistSq } from './utils/processing/distance';
import { analyzeImageStyle, suggestRecolorMode } from './utils/imageStyle';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<AnalysisWorkerMessage>) => {
  const message = event.data;
  if (message.type !== 'analyze') return;

  const { jobId, imageBitmap, distanceThreshold, extractColors, autoThreshold } = message;
  const post = (
    response: Omit<AnalysisWorkerResponse, 'jobId'>,
    transfer: Transferable[] = []
  ) => {
    ctx.postMessage({ ...response, jobId }, transfer);
  };

  try {
    post({ type: 'progress', progress: 0.1 });

    const canvas = new OffscreenCanvas(imageBitmap.width, imageBitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
    if (!context) throw new Error('Could not create an analysis canvas context.');

    context.drawImage(imageBitmap, 0, 0);
    post({ type: 'progress', progress: 0.4 });

    const imageData = context.getImageData(0, 0, imageBitmap.width, imageBitmap.height);
    const auto = autoThreshold && extractColors ? extractColorGroupsAuto(imageData) : null;
    // When auto grouping is used, computing the manual-threshold groups too was
    // a full redundant frequency-map + grouping pass.
    const analysis = auto ? null : analyzeImageData(imageData, distanceThreshold);
    const hasTransparency = auto ? detectTransparency(imageData) : analysis!.hasTransparency;
    const suggestedMode = extractColors
      ? suggestRecolorMode(analyzeImageStyle(imageData))
      : undefined;
    const groups = auto ? auto.groups : analysis!.groups;
    const allGroups = auto ? auto.allGroups : analysis!.allGroups;
    const totalSamples = auto ? auto.totalSamples : analysis!.totalSamples;
    const extraction = extractColors
      ? extractRegions(imageData, groups)
      : { regions: [], labelMap: new Uint32Array(0) };
    const { regions, labelMap } = extraction;
    const groupRepresentatives = groups.map((group) => ({
      id: group.id,
      rgb: hexToRgb(group.representativeHex ?? group.members[0]?.hex ?? ''),
    }));
    const features = extractColors
      ? addRemnantFeatures(imageData, groups, extractFeatures(imageData).features).map((feature) => {
          const rgb = hexToRgb(feature.meanHex);
          let groupId: string | undefined;
          let best = Infinity;
          for (const candidate of groupRepresentatives) {
            if (!candidate.rgb || !rgb) continue;
            const distance = perceptualDistSq(
              rgb.r, rgb.g, rgb.b,
              candidate.rgb.r, candidate.rgb.g, candidate.rgb.b
            );
            if (distance < best) {
              best = distance;
              groupId = candidate.id;
            }
          }
          return {
            ...feature,
            groupId,
            sourceWidth: imageBitmap.width,
            sourceHeight: imageBitmap.height,
          };
        })
      : [];
    post({ type: 'progress', progress: 0.9 });

    post({
      type: 'complete',
      result: {
        groups: extractColors ? groups : [],
        allGroups: extractColors ? allGroups : [],
        totalSamples: extractColors ? totalSamples : 0,
        suggestedThreshold: auto?.suggestedThreshold,
        suggestedMode,
        width: imageBitmap.width,
        height: imageBitmap.height,
        hasTransparency,
        includedColors: extractColors,
        regions,
        labelMap,
        features,
      },
    }, labelMap.buffer ? [labelMap.buffer] : []);
  } catch (error) {
    post({
      type: 'error',
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    imageBitmap.close();
  }
};
