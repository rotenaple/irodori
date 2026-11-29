import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  DEBUG_SCHEMA,
  DEBUG_VERSION,
  buildDebugConfig,
  debugConfigFileName,
  decodeLabelMap,
  deserializeGroupState,
  encodeLabelMap,
  parseDebugConfig,
  serializeGroupState,
} from '../../../utils/debugConfig';
import { createEmptyGroupState } from '../../../utils/groupOperations';
import type { GroupState } from '../../../utils/groupOperations';
import type { ColorGroup, DebugConfig, WorkerParameters } from '../../../types';

const group: ColorGroup = {
  id: 'g1',
  members: [{ hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, count: 4 }],
  totalCount: 4,
  representativeHex: '#ff0000',
  baseHue: 0,
};

function stateWithGroups(): GroupState {
  return {
    ...createEmptyGroupState(),
    colorGroups: [group],
    regions: [{
      id: 'r1', colorGroupId: 'g1', memberHex: '#ff0000',
      bbox: { x0: 0, y0: 0, x1: 1, y1: 1 }, centroid: { x: 0, y: 0 },
      pixelCount: 4, spans: [{ y: 0, x0: 0, x1: 1 }],
    }],
    enabledGroups: new Set(['g1']),
    selectedInGroup: { g1: '#ff0000' },
  };
}

const parameters: WorkerParameters = {
  upscaleFactor: 1,
  denoiseRadius: 0,
  edgeProtection: 50,
  disablePostProcessing: false,
  disableRecoloring: false,
  disableScaling: false,
  palette: [{ r: 255, g: 0, b: 0, hex: '#ff0000', id: 'g1', targetHex: '#00ff00' }],
  colorGroups: [group],
  smoothingLevels: 50,
  vertexInertia: 100,
  alphaSmoothness: 0,
  preserveTransparency: true,
  hasTransparency: false,
  recolorMode: 'tint',
  sourceWidth: 2,
  sourceHeight: 2,
};

function buildConfig(): DebugConfig {
  return buildDebugConfig({
    source: {
      fileName: 'flag.png', isSvg: false, width: 2, height: 2, sizeBytes: 12,
      dataUrl: 'data:image/png;base64,AAAA', svgContent: null,
    },
    parameters,
    recolorMode: 'tint',
    groupingDistance: 45,
    fullColorList: group.members,
    totalSamples: 4,
    features: [],
    imageDimensions: { width: 2, height: 2 },
    regionLabelMap: new Uint16Array([0, 1, 2, 0]),
    groupState: stateWithGroups(),
    now: () => new Date('2026-01-02T03:04:05.000Z'),
  });
}

describe('debug config helpers', () => {
  it('round-trips the group state including the enabled Set', () => {
    const original = stateWithGroups();
    const serialized = serializeGroupState(original);
    expect(serialized.enabledGroupIds).toEqual(['g1']);
    expect(serialized).not.toHaveProperty('enabledGroups');

    const restored = deserializeGroupState(serialized);
    expect(restored.enabledGroups).toBeInstanceOf(Set);
    expect([...restored.enabledGroups]).toEqual(['g1']);
    expect(restored.colorGroups).toEqual(original.colorGroups);
    expect(restored.regions).toEqual(original.regions.map((region, index) => ({ ...region, label: index + 1 })));
  });

  it('embeds the exact worker parameters and full session metadata', () => {
    const config = buildConfig();
    expect(config.schema).toBe(DEBUG_SCHEMA);
    expect(config.version).toBe(DEBUG_VERSION);
    expect(config.appVersion).toBe(APP_VERSION);
    expect(config.createdAt).toBe('2026-01-02T03:04:05.000Z');
    expect(config.parameters).toEqual(parameters);
    expect(config.session.groupingDistance).toBe(45);
    expect(config.session.recolorMode).toBe('tint');
    expect(config.source.dataUrl).toBe('data:image/png;base64,AAAA');
    // The label map is rebuilt from regions on import; embedding it made the
    // snapshot huge and slow to encode.
    expect(config.session.regionLabelMapBase64).toBeUndefined();
  });

  it('packs and unpacks the region label map without data loss', () => {
    const labels = new Uint16Array([0, 1, 2, 0, 65535, 7]);
    const encoded = encodeLabelMap(labels)!;
    expect(typeof encoded).toBe('string');
    expect(decodeLabelMap(encoded)).toEqual(labels);
    expect(decodeLabelMap(undefined)).toBeUndefined();
    expect(decodeLabelMap('not base64!!!')).toBeUndefined();
  });

  it('parses a valid exported config after a JSON round-trip', () => {
    const config = buildConfig();
    expect(parseDebugConfig(JSON.stringify(config))).toEqual(config);
  });

  it('rejects malformed, foreign, or unsupported configs with clear errors', () => {
    expect(() => parseDebugConfig('{oops')).toThrow(/not valid JSON/);
    expect(() => parseDebugConfig('null')).toThrow(/does not contain a debug config/);
    expect(() => parseDebugConfig('{}')).toThrow(/not an Irodori debug config/);

    const config = buildConfig();
    expect(() => parseDebugConfig(JSON.stringify({ ...config, version: 99 })))
      .toThrow(/Unsupported debug config version/);
    expect(() => parseDebugConfig(JSON.stringify({ ...config, source: {} })))
      .toThrow(/source image/);
    expect(() => parseDebugConfig(JSON.stringify({ ...config, source: { ...config.source, dataUrl: null } })))
      .toThrow(/source image/);
    expect(() => parseDebugConfig(JSON.stringify({ ...config, parameters: undefined })))
      .toThrow(/processing parameters/);
    expect(() => parseDebugConfig(JSON.stringify({
      ...config,
      session: { ...config.session, groupState: {} },
    }))).toThrow(/group state/);
    expect(() => parseDebugConfig(JSON.stringify({
      ...config,
      session: { ...config.session, groupingDistance: 'many' },
    }))).toThrow(/grouping distance/);
  });

  it('names exports after the source file', () => {
    expect(debugConfigFileName('union jack.png')).toBe('union jack-irodori-debug.json');
    expect(debugConfigFileName('logo')).toBe('logo-irodori-debug.json');
    expect(debugConfigFileName('')).toBe('image-irodori-debug.json');
  });
});
