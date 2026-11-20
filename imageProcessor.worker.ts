import { ColorRGB, WorkerMessage, TintSettings } from './types';
import {
    hexToRgb,
    applyMedianFilter,
    applyTintToRgb
} from './utils/colorUtils';
import { buildPaletteIndex, nearestPaletteInGroup, packRgb } from './utils/processing/paletteIndex';
import { majorityDownsample } from './utils/processing/pixelArt';
import { applyBleedGuard } from './utils/processing/bleedGuard';
import { perceptualDistSq } from './utils/processing/distance';
import { buildNearestColorLut, lookupNearestColor } from './utils/processing/nearestColorLut';
import { computeOutputDimensions, computeWorkingDimensions } from './utils/processing/downscale';
import { compressCanvas } from './utils/processing/compress';

const rgbToInt = packRgb;

const getDistSq = perceptualDistSq;

function tintRgb(r: number, g: number, b: number, baseHue: number, tint: TintSettings): ColorRGB {
    return applyTintToRgb({ r, g, b }, baseHue, tint);
}

self.onmessage = async (e: MessageEvent<WorkerMessage>) => {
    if (e.data.type !== 'process') return;
    const totalStart = performance.now();
    const { jobId, imageBitmap, parameters } = e.data;
    const { upscaleFactor, denoiseRadius, edgeProtection, vertexInertia, disablePostProcessing, disableRecoloring, disableScaling, palette, smoothingLevels, alphaSmoothness, preserveTransparency, hasTransparency, recolorMode, tintOverrides, pixelArtConfig } = parameters;
    const postProgress = (progress: number) => {
        self.postMessage({ type: 'progress', jobId, progress: Math.max(0, Math.min(1, progress)) });
    };
    postProgress(0.02);
    const preserveAlpha = preserveTransparency && Boolean(hasTransparency);

    // Disabled groups are not in the palette. Preserve their exact member
    // colors instead of letting them fall through to the nearest enabled
    // group, which would quietly recolor a group the user switched off.
    const preserveKeys = new Set<number>();
    if (parameters.disabledGroups && parameters.disabledGroups.length > 0) {
        const disabled = new Set(parameters.disabledGroups);
        for (const group of parameters.colorGroups ?? []) {
            if (!disabled.has(group.id)) continue;
            for (const member of group.members) {
                const rgb = hexToRgb(member.hex);
                if (rgb) preserveKeys.add(packRgb(rgb.r, rgb.g, rgb.b));
            }
        }
    }

    try {
        const sourceWidth = imageBitmap.width, sourceHeight = imageBitmap.height;
        let nativeWidth = sourceWidth, nativeHeight = sourceHeight;
        let targetUpscale = 1;
        if (!disableScaling) {
            targetUpscale = upscaleFactor === 'NS'
                ? (sourceWidth >= sourceHeight ? Math.min(535 / sourceWidth, 355 / sourceHeight) : Math.min(321 / sourceWidth, 568 / sourceHeight))
                : (upscaleFactor as number);
        }
        const output = computeOutputDimensions(sourceWidth, sourceHeight, targetUpscale);

        const nativeCanvas = new OffscreenCanvas(sourceWidth, sourceHeight);
        const nCtx = nativeCanvas.getContext('2d', { willReadFrequently: true, alpha: true });
        nCtx!.drawImage(imageBitmap, 0, 0);
        postProgress(0.08);

        // --- PIXEL ART MODE ---
        if (pixelArtConfig && pixelArtConfig.enabled) {
            const blockW = Math.max(1, pixelArtConfig.pixelWidth);
            const blockH = Math.max(1, pixelArtConfig.pixelHeight);
            const offX = pixelArtConfig.offsetX || 0;
            const offY = pixelArtConfig.offsetY || 0;

            const processW = nativeWidth - offX;
            const processH = nativeHeight - offY;
            const targetW = Math.floor(processW / blockW);
            const targetH = Math.floor(processH / blockH);

            if (targetW <= 0 || targetH <= 0) {
                // Fallback if settings result in invalid size
                self.postMessage({ type: 'complete', jobId, error: 'Pixel Art settings resulted in invalid image size.' });
                return;
            }

            const pCanvas = new OffscreenCanvas(targetW, targetH);
            const pCtx = pCanvas.getContext('2d', { willReadFrequently: true, alpha: true });

            // Sample the majority color in each block rather than taking a
            // single nearest pixel. This matches the UI's "majority color"
            // description and avoids dropping thin details arbitrarily.
            const sourceRegionW = targetW * blockW;
            const sourceRegionH = targetH * blockH;
            const sourceRegion = nCtx!.getImageData(offX, offY, sourceRegionW, sourceRegionH);
            const reduced = majorityDownsample(sourceRegion, blockW, blockH);
            pCtx!.putImageData(reduced, 0, 0);
            postProgress(0.2);

            if (!disableRecoloring) {
                const pData = pCtx!.getImageData(0, 0, targetW, targetH);
                const pixels = pData.data;
                const paletteSize = palette.length;

                // Prepare Palette & Cache
                const pTR = new Uint8Array(paletteSize), pTG = new Uint8Array(paletteSize), pTB = new Uint8Array(paletteSize);
                const paletteIndex = buildPaletteIndex(palette, parameters.colorGroups ?? []);
                const colorToIdxCache = paletteIndex.colorToPaletteIdx;
                const groupById = new Map((parameters.colorGroups ?? []).map(group => [group.id, group]));
                const isTint = recolorMode === 'tint' && tintOverrides;
                const nearestLut = buildNearestColorLut(palette);

                for (let i = 0; i < paletteSize; i++) {
                    const p = palette[i];

                    // Target Color Calculation
                    let tr = p.r, tg = p.g, tb = p.b;
                    if (p.targetHex) {
                        const trgb = hexToRgb(p.targetHex);
                        if (trgb) { tr = trgb.r; tg = trgb.g; tb = trgb.b; }
                    } else if (isTint && tintOverrides?.[p.id] !== undefined) {
                        const group = groupById.get(p.id);
                        const tinted = tintRgb(p.r, p.g, p.b, group?.baseHue ?? 0, tintOverrides[p.id]);
                        tr = tinted.r; tg = tinted.g; tb = tinted.b;
                    }
                    pTR[i] = tr; pTG[i] = tg; pTB[i] = tb;
                }

                // Apply Recoloring
                for (let i = 0; i < pixels.length; i += 4) {
                    if (pixels[i + 3] === 0) continue; // Skip transparent
                    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
                    const key = rgbToInt(r, g, b);
                    if (preserveKeys.has(key)) continue;
                    let pIdx = colorToIdxCache.get(key);

                    if (pIdx === undefined) {
                        pIdx = lookupNearestColor(nearestLut, r, g, b);
                        colorToIdxCache.set(key, pIdx);
                    }

                    if (pIdx !== undefined) {
                        pixels[i] = pTR[pIdx];
                        pixels[i + 1] = pTG[pIdx];
                        pixels[i + 2] = pTB[pIdx];
                    }
                }
                pCtx!.putImageData(pData, 0, 0);
            }

            postProgress(0.7);

            // Integer scaling to fit the target output size. If the chosen
            // grid is finer than the output target, fail clearly instead of
            // silently producing an oversized image.
            const maxW = nativeWidth * targetUpscale;
            const maxH = nativeHeight * targetUpscale;
            if (targetW > maxW || targetH > maxH) {
                self.postMessage({
                    type: 'complete',
                    jobId,
                    error: 'Pixel Art resolution exceeds the selected output size. Increase the pixel size or disable automatic scaling.',
                });
                return;
            }
            const scale = Math.max(1, Math.floor(Math.min(maxW / targetW, maxH / targetH)));

            const finalW = targetW * scale;
            const finalH = targetH * scale;

            const fCanvas = new OffscreenCanvas(finalW, finalH);
            const fCtx = fCanvas.getContext('2d');
            fCtx!.imageSmoothingEnabled = false;
            fCtx!.drawImage(pCanvas, 0, 0, finalW, finalH);

            postProgress(0.95);
            const compression = await compressCanvas(fCanvas, false, preserveAlpha);
            self.postMessage({
                type: 'complete',
                jobId,
                result: compression.blob,
                compression: compression.report,
            });
            return;
        }

        // Pre-downscale before the color/edge pipeline. This is the largest
        // performance win for NationStates-sized output from large sources.
        const working = computeWorkingDimensions(sourceWidth, sourceHeight, targetUpscale);
        let workingCanvas = nativeCanvas;
        let wCtx = nCtx!;
        if (working.width !== sourceWidth || working.height !== sourceHeight) {
            workingCanvas = new OffscreenCanvas(working.width, working.height);
            wCtx = workingCanvas.getContext('2d', { willReadFrequently: true, alpha: true })!;
            wCtx.drawImage(nativeCanvas, 0, 0, working.width, working.height);
        }
        nativeWidth = working.width;
        nativeHeight = working.height;

        if (!disablePostProcessing && denoiseRadius > 0) {
            const dStart = performance.now();
            wCtx!.putImageData(applyMedianFilter(wCtx!.getImageData(0, 0, nativeWidth, nativeHeight), denoiseRadius), 0, 0);
            console.log(`[WORKER] Denoise: ${Math.round(performance.now() - dStart)}ms`);
            postProgress(0.12);
        }

        if (disableRecoloring) {
            const fCanvas = new OffscreenCanvas(output.width, output.height);
            fCanvas.getContext('2d')!.drawImage(workingCanvas, 0, 0, output.width, output.height);
            postProgress(0.95);
            const compression = await compressCanvas(fCanvas, upscaleFactor === 'NS', preserveAlpha);
            self.postMessage({
                type: 'complete',
                jobId,
                result: compression.blob,
                compression: compression.report,
            });
            return;
        }

        // --- PHASE 1: COLOR SOLVE (Unique Cache) ---
        const p1Start = performance.now();
        const nativePixelData = wCtx!.getImageData(0, 0, nativeWidth, nativeHeight).data;
        let lowResIdxMap: Int16Array<ArrayBufferLike> = new Int16Array(nativeWidth * nativeHeight);
        const paletteSize = palette.length;

        const paletteIndex = buildPaletteIndex(palette, parameters.colorGroups ?? []);
        const colorToIdxCache = paletteIndex.colorToPaletteIdx;
        const nearestLut = buildNearestColorLut(palette);
        const groupCount = paletteIndex.groupCount;
        const paletteToGroupKey = paletteIndex.paletteToGroupKey;
        const colorR = paletteIndex.colorR;
        const colorG = paletteIndex.colorG;
        const colorB = paletteIndex.colorB;
        const groupById = new Map((parameters.colorGroups ?? []).map(group => [group.id, group]));

        let nativeAlpha: Uint8ClampedArray | null = null;
        if (preserveTransparency) {
            nativeAlpha = new Uint8ClampedArray(nativeWidth * nativeHeight);
        }

        for (let i = 0; i < nativePixelData.length; i += 4) {
            const r = nativePixelData[i], g = nativePixelData[i + 1], b = nativePixelData[i + 2];
            const key = rgbToInt(r, g, b);
            const pxIdx = i >> 2;

            if (preserveKeys.has(key)) {
                lowResIdxMap[pxIdx] = -1;
                if (nativeAlpha) nativeAlpha[pxIdx] = nativePixelData[i + 3];
                continue;
            }

            let pIdx = colorToIdxCache.get(key);
            if (pIdx === undefined) {
                pIdx = lookupNearestColor(nearestLut, r, g, b);
                colorToIdxCache.set(key, pIdx);
            }
            lowResIdxMap[pxIdx] = pIdx;
            if (nativeAlpha) nativeAlpha[pxIdx] = nativePixelData[i + 3];
        }
        console.log(`[WORKER] Phase 1: ${Math.round(performance.now() - p1Start)}ms`);
        postProgress(0.35);

        // --- PHASE 2: SPARSE BLEED GUARD (Activity Mask + Color Tracking) ---
        if (edgeProtection > 0 && !disablePostProcessing) {
            const p2Start = performance.now();
            lowResIdxMap = applyBleedGuard({
                width: nativeWidth,
                height: nativeHeight,
                indices: lowResIdxMap,
                pixels: nativePixelData,
                paletteIndex,
                edgeProtection,
                vertexInertia,
            });
            console.log(`[WORKER] Phase 2: ${Math.round(performance.now() - p2Start)}ms`);
            postProgress(0.55);
        }

        // --- PHASE 3: RECONSTRUCTION (LUT Optimized) ---
        const p3Start = performance.now();
        const outputScale = Math.max(output.width / nativeWidth, output.height / nativeHeight);
        const wScale = outputScale * 4;
        const sScale = (nativeWidth * wScale * nativeHeight * wScale) > 10000000 ? Math.sqrt(10000000 / (nativeWidth * nativeHeight)) : wScale;
        const fWWidth = Math.round(nativeWidth * sScale), fWHeight = Math.round(nativeHeight * sScale);

        const wCanvas = new OffscreenCanvas(fWWidth, fWHeight);
        const hResCtx = wCanvas.getContext('2d', { willReadFrequently: true });
        hResCtx!.drawImage(workingCanvas, 0, 0, fWWidth, fWHeight);
        const hResData = hResCtx!.getImageData(0, 0, fWWidth, fWHeight).data;
        const outData = new Uint8ClampedArray(hResData.length);

        const pTR = new Uint8Array(paletteSize), pTG = new Uint8Array(paletteSize), pTB = new Uint8Array(paletteSize);
        const isTint = recolorMode === 'tint' && tintOverrides;
        for (let i = 0; i < paletteSize; i++) {
            const p = palette[i];
            let r = p.r, g = p.g, b = p.b;

            // Prioritize explicit targetHex (from manual override or synced tint)
            if (p.targetHex) {
                const trgb = hexToRgb(p.targetHex);
                if (trgb) { r = trgb.r; g = trgb.g; b = trgb.b; }
            } else if (isTint && tintOverrides?.[p.id] !== undefined) {
                const group = groupById.get(p.id);
                const tinted = tintRgb(r, g, b, group?.baseHue ?? 0, tintOverrides[p.id]);
                r = tinted.r; g = tinted.g; b = tinted.b;
            }
            pTR[i] = r; pTG[i] = g; pTB[i] = b;
        }

        const intensity = (disablePostProcessing ? 0 : smoothingLevels) / 100;
        const k = 28 * (1 - intensity) + 8 * intensity, dz = 0.15 * (1 - intensity);
        const sigmoidLUT = new Float32Array(1025);
        const s0 = 1 / (1 + Math.exp(-k * -0.5)), s1 = 1 / (1 + Math.exp(-k * 0.5));
        for (let i = 0; i <= 1024; i++) {
            let t = i / 1024;
            if (t < dz) t = 0; else if (t > (1 - dz)) t = 1;
            sigmoidLUT[i] = ((1 / (1 + Math.exp(-k * (t - 0.5)))) - s0) / (s1 - s0);
        }

        const aI = (alphaSmoothness || 0) / 100;
        const aSigmoidLUT = new Float32Array(256);
        const ka = 20 * (1 - aI) + 2 * aI, as0 = 1 / (1 + Math.exp(-ka * -0.5)), as1 = 1 / (1 + Math.exp(-ka * 0.5));
        for (let i = 0; i < 256; i++) {
            const t = i / 255;
            aSigmoidLUT[i] = ((1 / (1 + Math.exp(-ka * (t - 0.5)))) - as0) / (as1 - as0);
        }

        const maxGroups = groupCount + paletteSize;
        const rw = new Float32Array(maxGroups), rAdj = new Uint8Array(maxGroups);
        // Generation stamps avoid filling both arrays for every output pixel.
        const rwStamp = new Uint32Array(maxGroups), rAdjStamp = new Uint32Array(maxGroups);
        let pixelStamp = 0;
        const uC = new Uint16Array(maxGroups), sC = new Uint16Array(maxGroups);
        const sX = fWWidth / nativeWidth, sY = fWHeight / nativeHeight;

        for (let y = 0; y < fWHeight; y++) {
            if ((y & 63) === 0) postProgress(0.55 + 0.35 * (y / fWHeight));
            const ly = Math.min(nativeHeight - 1, (y / sY) | 0), nativeRow = ly * nativeWidth;
            for (let x = 0; x < fWWidth; x++) {
                const lx = Math.min(nativeWidth - 1, (x / sX) | 0), oIdx = (y * fWWidth + x) << 2;
                const coreIndex = lowResIdxMap[nativeRow + lx];

                // Preserved (disabled) pixels bypass palette reconstruction.
                if (coreIndex === -1) {
                    outData[oIdx] = hResData[oIdx];
                    outData[oIdx + 1] = hResData[oIdx + 1];
                    outData[oIdx + 2] = hResData[oIdx + 2];
                    outData[oIdx + 3] = nativeAlpha
                        ? nativeAlpha[nativeRow + lx]
                        : hResData[oIdx + 3];
                    continue;
                }

                const rR = hResData[oIdx], rG = hResData[oIdx + 1], rB = hResData[oIdx + 2];
                pixelStamp++;
                let ucLen = 0;
                const y0 = Math.max(0, ly - 2), y1 = Math.min(nativeHeight - 1, ly + 2);
                const x0 = Math.max(0, lx - 2), x1 = Math.min(nativeWidth - 1, lx + 2);
                for (let ny = y0; ny <= y1; ny++) {
                    const dy = Math.abs(ny - ly), nRow = ny * nativeWidth;
                    for (let nx = x0; nx <= x1; nx++) {
                        const nIdx = lowResIdxMap[nRow + nx];
                        if (nIdx < 0) continue;
                        const gKey = paletteToGroupKey[nIdx];
                        if (rwStamp[gKey] !== pixelStamp) {
                            rwStamp[gKey] = pixelStamp;
                            rw[gKey] = 0;
                            uC[ucLen++] = gKey;
                        }
                        rw[gKey] += (Math.abs(nx - lx) > 1 || dy > 1) ? 0.2 : (Math.abs(nx - lx) > 0 || dy > 0) ? 0.5 : 1.0;
                    }
                }

                if (ucLen === 1) {
                    const coreIdx = lowResIdxMap[nativeRow + lx];
                    const id = paletteToGroupKey[coreIdx] === uC[0]
                        ? coreIdx
                        : nearestPaletteInGroup(paletteIndex, uC[0], rR, rG, rB);
                    outData[oIdx] = pTR[id]; outData[oIdx + 1] = pTG[id]; outData[oIdx + 2] = pTB[id];
                    outData[oIdx + 3] = nativeAlpha ? (aI === 0 ? nativeAlpha[nativeRow + lx] : (aSigmoidLUT[hResData[oIdx + 3]] * 255) | 0) : 255;
                    continue;
                }

                let scLen = 0;
                cand: for (let i = 0; i < ucLen; i++) {
                    const gKeyI = uC[i];
                    const rI = colorR[gKeyI], gI = colorG[gKeyI], bI = colorB[gKeyI];
                    for (let j = 0; j < ucLen; j++) {
                        const gKeyJ = uC[j]; if (gKeyJ === gKeyI) continue;
                        const rJ = colorR[gKeyJ], gJ = colorG[gKeyJ], bJ = colorB[gKeyJ];
                        for (let k = 0; k < ucLen; k++) {
                            const gKeyK = uC[k]; if (gKeyK === gKeyI || gKeyJ === gKeyK) continue;
                            const rK = colorR[gKeyK], gK = colorG[gKeyK], bK = colorB[gKeyK];
                            const dAB = getDistSq(rJ, gJ, bJ, rK, gK, bK);
                            const dAC = getDistSq(rJ, gJ, bJ, rI, gI, bI);
                            const dBC = getDistSq(rK, gK, bK, rI, gI, bI);
                            // Tightened from 1.21 to 1.02 and removed 100 noise floor for low-contrast edges
                            if (dAC + dBC + 2 * Math.sqrt(dAC * dBC) < dAB * 1.02 && rw[gKeyJ] > rw[gKeyI] && rw[gKeyK] > rw[gKeyI]) continue cand;
                        }
                    }
                    sC[scLen++] = gKeyI;
                }

                const y30 = Math.max(0, ly - 1), y31 = Math.min(nativeHeight - 1, ly + 1);
                const x30 = Math.max(0, lx - 1), x31 = Math.min(nativeWidth - 1, lx + 1);
                for (let ny = y30; ny <= y31; ny++) {
                    const row = ny * nativeWidth;
                    for (let nx = x30; nx <= x31; nx++) {
                        const nIdx = lowResIdxMap[row + nx];
                        if (nIdx < 0) continue;
                        const gKey = paletteToGroupKey[nIdx];
                        rAdjStamp[gKey] = pixelStamp;
                        rAdj[gKey] = 1;
                    }
                }

                let maxS = -Infinity, m1 = sC[0];
                for (let i = 0; i < scLen; i++) {
                    const gKey = sC[i];
                    const adjacent = rAdjStamp[gKey] === pixelStamp && rAdj[gKey] ? 0 : -1000;
                    const score = (rw[gKey] * 10) + adjacent - getDistSq(rR, rG, rB, colorR[gKey], colorG[gKey], colorB[gKey]);
                    if (score > maxS) { maxS = score; m1 = gKey; }
                }

                let m2 = m1, sM2 = -Infinity;
                for (let i = 0; i < scLen; i++) {
                    const gKey = sC[i];
                    if (gKey === m1) continue;
                    const adjacent = rAdjStamp[gKey] === pixelStamp && rAdj[gKey] ? 0 : -1000;
                    const score = (rw[gKey] * 10) + adjacent - getDistSq(rR, rG, rB, colorR[gKey], colorG[gKey], colorB[gKey]);
                    if (score > sM2) { sM2 = score; m2 = gKey; }
                }
                if (sM2 <= -500) m2 = m1;

                const coreGroupKey = paletteToGroupKey[coreIndex];
                let isS = false;
                for (let i = 0; i < scLen; i++) if (sC[i] === coreGroupKey) { isS = true; break; }
                const bA = isS ? coreGroupKey : m1;
                let bB = (bA === m1) ? m2 : m1;
                if (rw[bB] < 0.3) bB = bA;

                const bAIdx = coreGroupKey === bA
                    ? coreIndex
                    : nearestPaletteInGroup(paletteIndex, bA, rR, rG, rB);
                const bBIdx = coreGroupKey === bB
                    ? coreIndex
                    : nearestPaletteInGroup(paletteIndex, bB, rR, rG, rB);
                const cAr = colorR[bA], cAg = colorG[bA], cAb = colorB[bA];
                const cBr = colorR[bB], cBg = colorG[bB], cBb = colorB[bB];

                if (bA === bB || intensity === 0) {
                    const win = (getDistSq(rR, rG, rB, cAr, cAg, cAb) < getDistSq(rR, rG, rB, cBr, cBg, cBb)) ? bAIdx : bBIdx;
                    outData[oIdx] = pTR[win]; outData[oIdx + 1] = pTG[win]; outData[oIdx + 2] = pTB[win];
                } else {
                    const c1r = cAr, c1g = cAg, c1b = cAb, dr = cBr - c1r, dg = cBg - c1g, db = cBb - c1b, lSq = dr * dr + dg * dg + db * db;
                    let t = lSq > 0 ? Math.max(0, Math.min(1, ((rR - c1r) * dr + (rG - c1g) * dg + (rB - c1b) * db) / lSq)) : 0;
                    if (t > 0 && t < 1 && (t < 0.4 || t > 0.6)) {
                        const mr = (c1r + cBr) / 2, mg = (c1g + cBg) / 2, mb = (c1b + cBb) / 2, rDSq = getDistSq(c1r, c1g, c1b, mr, mg, mb);
                        let ok = false;
                        const sRad = intensity > 0.7 ? 3 : 2;
                        search: for (let ny = -sRad; ny <= sRad; ny++) {
                            for (let nx = -sRad; nx <= sRad; nx++) {
                                if (nx === 0 && ny === 0) continue;
                                const nY = Math.max(0, Math.min(fWHeight - 1, y + ny)), nX = Math.max(0, Math.min(fWWidth - 1, x + nx)), nI = (nY * fWWidth + nX) << 2;
                                if (getDistSq(hResData[nI], hResData[nI + 1], hResData[nI + 2], mr, mg, mb) < rDSq * (0.6 + intensity * 0.2)) { ok = true; break search; }
                            }
                        }
                        // Keep a small blend instead of snapping fully: a
                        // hard 0/1 flip is what makes recoloured edges look
                        // jagged, especially when the two target colours are
                        // far apart in tint mode.
                        if (!ok) t = t < 0.5 ? 0.12 : 0.88;
                    }
                    if (t > 0 && t < 0.25 && getDistSq(rR, rG, rB, c1r, c1g, c1b) < lSq * (0.05 * (1 - intensity))) t = 0.08;
                    const fT = sigmoidLUT[(t * 1024) | 0];
                    outData[oIdx] = (pTR[bAIdx] + fT * (pTR[bBIdx] - pTR[bAIdx])) | 0;
                    outData[oIdx + 1] = (pTG[bAIdx] + fT * (pTG[bBIdx] - pTG[bAIdx])) | 0;
                    outData[oIdx + 2] = (pTB[bAIdx] + fT * (pTB[bBIdx] - pTB[bAIdx])) | 0;
                }
                outData[oIdx + 3] = nativeAlpha && hResData[oIdx + 3] < 255 ? (aSigmoidLUT[hResData[oIdx + 3]] * 255) | 0 : 255;
            }
        }
        console.log(`[WORKER] Phase 3: ${Math.round(performance.now() - p3Start)}ms`);
        postProgress(0.92);

        hResCtx!.putImageData(new ImageData(outData, fWWidth, fWHeight), 0, 0);
        const fCanvas = new OffscreenCanvas(output.width, output.height);
        fCanvas.getContext('2d')!.drawImage(wCanvas, 0, 0, output.width, output.height);
        console.log(`[WORKER] Total: ${Math.round(performance.now() - totalStart)}ms`);
        postProgress(0.95);
        const compression = await compressCanvas(fCanvas, upscaleFactor === 'NS', preserveAlpha);
        self.postMessage({
            type: 'complete',
            jobId,
            result: compression.blob,
            compression: compression.report,
        });
    } catch (e: any) { self.postMessage({ type: 'complete', jobId, error: e.message }); }
};