import packageInfo from '../package.json';
import type {
  DebugConfig,
  ImageFeature,
  RecolorMode,
  WorkerParameters,
} from '../types';
import type { ColorInstance } from '../types';

// GroupState lives in utils/groupOperations; importing it as a value-free type
// here keeps this module dependency-light and easy to unit test.
type GroupStateLike = import('./groupOperations').GroupState;

export const DEBUG_SCHEMA = 'irodori-debug' as const;
export const DEBUG_VERSION = 1 as const;
export const APP_VERSION: string = packageInfo.version;

/** Convert the in-memory group state (which owns a Set) to plain JSON. */
export function serializeGroupState(state: GroupStateLike): DebugConfig['session']['groupState'] {
  return {
    colorGroups: state.colorGroups,
    regions: state.regions,
    manualLayerIds: state.manualLayerIds,
    selectedInGroup: state.selectedInGroup,
    enabledGroupIds: [...state.enabledGroups],
    colorOverrides: state.colorOverrides,
    tintOverrides: state.tintOverrides,
    supergroups: state.supergroups,
  };
}

/** Rebuild the in-memory group state from a parsed snapshot. */
export function deserializeGroupState(
  saved: DebugConfig['session']['groupState']
): GroupStateLike {
  const regions = (saved.regions ?? []).map((region, index) => ({
    ...region,
    label: region.label ?? index + 1,
    bbox: { ...region.bbox },
    centroid: { ...region.centroid },
    spans: region.spans ?? [],
  }));
  const colorGroups = (saved.colorGroups ?? []).map((group) => {
    const copy = { ...group, members: group.members ?? [] };
    if (group.featureIds) copy.featureIds = [...group.featureIds];
    if (group.regionIds) copy.regionIds = [...group.regionIds];
    return copy;
  });
  const manualLayerIds = saved.manualLayerIds ?? [];
  return {
    colorGroups: colorGroups.map((group) => (
      manualLayerIds.includes(group.id) ? { ...group, deletable: true } : group
    )),
    regions,
    // Older shape-created groups were also listed as manual layers. Repair
    // that invalid overlap so deleting them works and invariants pass.
    manualLayerIds: manualLayerIds.filter(
      (id) => !colorGroups.some((group) => group.id === id)
    ),
    selectedInGroup: saved.selectedInGroup ?? {},
    enabledGroups: new Set(saved.enabledGroupIds ?? []),
    colorOverrides: saved.colorOverrides ?? {},
    tintOverrides: saved.tintOverrides ?? {},
    supergroups: saved.supergroups ?? [],
  };
}

/** Pack a source-resolution region label map into a compact base64 string. */
export function encodeLabelMap(labelMap?: Uint16Array): string | undefined {
  if (!labelMap) return undefined;
  const bytes = new Uint8Array(labelMap.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < labelMap.length; i++) view.setUint16(i * 2, labelMap[i], true);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Decode a snapshot's region label map; returns undefined when absent/invalid. */
export function decodeLabelMap(value?: string): Uint16Array | undefined {
  if (!value) return undefined;
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    const out = new Uint16Array(bytes.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = view.getUint16(i * 2, true);
    return out;
  } catch {
    return undefined;
  }
}

export interface BuildDebugConfigArgs {
  source: DebugConfig['source'];
  parameters: WorkerParameters;
  recolorMode: RecolorMode;
  groupingDistance: number;
  fullColorList: ColorInstance[];
  totalSamples: number;
  features: ImageFeature[];
  imageDimensions: { width: number; height: number } | null;
  regionLabelMap?: Uint16Array | Uint32Array | null;
  groupState: GroupStateLike;
  /** Injectable clock so tests can assert deterministic metadata. */
  now?: () => Date;
}

/**
 * Assemble a complete, self-contained reproduction snapshot. `parameters` is
 * the same object the app posts to the worker, so the exported config cannot
 * drift from what actually produced the output.
 */
export function buildDebugConfig({
  source,
  parameters,
  recolorMode,
  groupingDistance,
  fullColorList,
  totalSamples,
  features,
  imageDimensions,
  regionLabelMap,
  groupState,
  now = () => new Date(),
}: BuildDebugConfigArgs): DebugConfig {
  // Kept in the signature for callers/tests; no longer serialised.
  void regionLabelMap;
  return {
    schema: DEBUG_SCHEMA,
    version: DEBUG_VERSION,
    createdAt: now().toISOString(),
    appVersion: APP_VERSION,
    source,
    parameters,
    session: {
      recolorMode,
      groupingDistance,
      fullColorList,
      totalSamples,
      features,
      imageDimensions,
      // The label map is derivable from `regions` and dominated export size
      // (5.8 s / 10 MB for 4 MP). Rebuild it on import instead.
      regionLabelMapBase64: undefined,
      groupState: serializeGroupState(groupState),
    },
  };
}

/** Validate and parse a snapshot file imported by the user. */
export function parseDebugConfig(text: string): DebugConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('The file does not contain a debug config.');
  }
  const config = raw as Partial<DebugConfig>;
  if (config.schema !== DEBUG_SCHEMA) {
    throw new Error('This is not an Irodori debug config.');
  }
  if (config.version !== DEBUG_VERSION) {
    throw new Error(
      `Unsupported debug config version ${String(config.version)} (expected ${DEBUG_VERSION}).`
    );
  }
  if (!config.source || typeof config.source !== 'object') {
    throw new Error('The debug config is missing its source image information.');
  }
  if (typeof config.source.dataUrl !== 'string' || config.source.dataUrl.length === 0) {
    throw new Error('The debug config does not contain a source image.');
  }
  const parameters = config.parameters as DebugConfig['parameters'] | undefined;
  if (!parameters || typeof parameters !== 'object') {
    throw new Error('The debug config is missing its processing parameters.');
  }
  if (!Array.isArray(parameters.palette) || !Array.isArray(parameters.colorGroups)) {
    throw new Error('The debug config has invalid processing parameters.');
  }
  if (parameters.regions !== undefined && !Array.isArray(parameters.regions)) {
    throw new Error('The debug config has invalid region data.');
  }
  const session = config.session as DebugConfig['session'] | undefined;
  if (!session || !session.groupState || !Array.isArray(session.groupState.colorGroups)) {
    throw new Error('The debug config is missing its group state.');
  }
  if (typeof session.groupingDistance !== 'number' || !Number.isFinite(session.groupingDistance)) {
    throw new Error('The debug config has an invalid grouping distance.');
  }
  if (!Array.isArray(session.features) || !Array.isArray(session.fullColorList)) {
    throw new Error('The debug config has invalid analysis data.');
  }
  if (session.imageDimensions !== null && session.imageDimensions !== undefined
    && (typeof session.imageDimensions !== 'object'
      || !Number.isFinite(session.imageDimensions.width)
      || !Number.isFinite(session.imageDimensions.height))) {
    throw new Error('The debug config has invalid image dimensions.');
  }
  const state = session.groupState;
  if (!Array.isArray(state.regions)
    || !Array.isArray(state.manualLayerIds)
    || !Array.isArray(state.enabledGroupIds)
    || !Array.isArray(state.supergroups)
    || typeof state.selectedInGroup !== 'object'
    || typeof state.colorOverrides !== 'object'
    || typeof state.tintOverrides !== 'object') {
    throw new Error('The debug config has invalid group state.');
  }
  return config as DebugConfig;
}

/** Suggest a download name that mirrors the app's normal export naming. */
export function debugConfigFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot !== -1 ? fileName.slice(0, dot) : fileName || 'image';
  return `${base}-irodori-debug.json`;
}
