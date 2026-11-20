/// <reference lib="webworker" />

import type { AnalysisWorkerMessage, AnalysisWorkerResponse } from './types';
import { analyzeImageData } from './utils/imageAnalysis';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<AnalysisWorkerMessage>) => {
  const message = event.data;
  if (message.type !== 'analyze') return;

  const { jobId, imageBitmap, distanceThreshold, extractColors } = message;
  const post = (response: Omit<AnalysisWorkerResponse, 'jobId'>) => {
    ctx.postMessage({ ...response, jobId });
  };

  try {
    post({ type: 'progress', progress: 0.1 });

    const canvas = new OffscreenCanvas(imageBitmap.width, imageBitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
    if (!context) throw new Error('Could not create an analysis canvas context.');

    context.drawImage(imageBitmap, 0, 0);
    post({ type: 'progress', progress: 0.4 });

    const imageData = context.getImageData(0, 0, imageBitmap.width, imageBitmap.height);
    const analysis = analyzeImageData(imageData, distanceThreshold);
    post({ type: 'progress', progress: 0.9 });

    post({
      type: 'complete',
      result: {
        groups: extractColors ? analysis.groups : [],
        allGroups: extractColors ? analysis.allGroups : [],
        totalSamples: extractColors ? analysis.totalSamples : 0,
        width: analysis.width,
        height: analysis.height,
        hasTransparency: analysis.hasTransparency,
        includedColors: extractColors,
      },
    });
  } catch (error) {
    post({
      type: 'error',
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    imageBitmap.close();
  }
};
