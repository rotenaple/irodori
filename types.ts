
export interface ColorRGB {
  r: number;
  g: number;
  b: number;
}

/** The whole image uses exactly one recolouring method. */
export type RecolorMode = 'palette' | 'tint';

export interface PaletteColor extends ColorRGB {
  hex: string;
  id: string;
  targetHex?: string;
}

export interface ColorInstance {
  hex: string;
  rgb: ColorRGB;
  count: number;
  percentage?: number;
  score?: number;
}

export interface ColorGroup {
  id: string;
  /** Spatial shapes owned by this group (all other properties stay colour-based). */
  regionIds?: string[];
  /** Detected image features whose mean colour belongs to this group. */
  featureIds?: string[];
  /** Created from a shape/part selection, so the user may delete it. */
  deletable?: boolean;
  members: ColorInstance[];
  totalCount: number;
  representativeHex?: string; // Cache the chosen representative or override
  baseHue?: number;           // For tint mode: the average/representative hue of the group (0-360)
  targetHue?: number;         // For tint mode: the target hue to shift to (0-360)
}

export interface Supergroup {
  id: string;
  label: string;
  memberGroupIds: string[]; // IDs of the ColorGroups belonging to this supergroup
  tint?: TintSettings; // The master tint for this supergroup (optional)
}

/** One contiguous run of pixels in a region row, in source-image coordinates. */
export interface RleSpan {
  y: number;
  x0: number;
  x1: number;
}

/** A spatially connected area that can be recoloured independently. */
export interface PixelRegion {
  id: string;
  /** Stable label used by the source-resolution label map. */
  label?: number;
  colorGroupId: string;
  memberHex: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  pixelCount: number;
  centroid: { x: number; y: number };
  spans: RleSpan[];
  /** Created by a shape tool rather than by automatic extraction. */
  manual?: boolean;
}

/** A spatially and colour-coherent part of the image (hair, face, shirt, …). */
export interface ImageFeature {
  id: string;
  /** Colour group this feature was assigned to by default analysis. */
  groupId?: string;
  spans: RleSpan[];
  bbox: { x0: number; y0: number; x1: number; y1: number };
  centroid: { x: number; y: number };
  pixelCount: number;
  meanHex: string;
  /** Source image dimensions the spans are expressed in. */
  sourceWidth?: number;
  sourceHeight?: number;
  touchesBorder: boolean;
  area: 'top' | 'upper' | 'centre' | 'lower' | 'bottom';
}

/** A user selection painted over the source image. */
export interface ShapeSelection {
  spans: RleSpan[];
  pixelCount: number;
  sourceWidth: number;
  sourceHeight: number;
  /** Regions this selection replaces, so reassignment does not overlap. */
  sourceRegionIds?: string[];
  /** Source colours sampled from the selected pixels, used to build real groups. */
  samples?: ColorInstance[];
}

export interface DraggedItem {
  type: 'color' | 'group' | 'feature';
  colorHex?: string;
  featureId?: string;
  groupId: string;
}

export interface PixelArtConfig {
  enabled: boolean;
  pixelWidth: number;
  pixelHeight: number;
  lockAspect: boolean;
  showGrid: boolean;
  offsetX: number;
  offsetY: number;
  lockOffset: boolean;
}

export type ProcessingState = 'idle' | 'processing' | 'completed';

export interface TintSettings {
  hue: number;           // Target hue (0-360)
  saturation: number;    // Saturation adjustment (-100 to 100, 0 = no change)
  lightness: number;     // Lightness adjustment (-100 to 100, 0 = no change)
  hueForce: number;      // How strongly to apply hue shift (0-100, 100 = full)
  saturationForce: number; // How strongly to apply saturation shift (0-100, 100 = full)
  lightnessForce: number;  // How strongly to apply lightness shift (0-100, 100 = full)
  /**
   * The group's representative colour. When the group itself is achromatic,
   * tinting gives its members the target hue (otherwise neutral pixels would
   * have no chroma to rotate). Set automatically; not a user control.
   */
  representativeHex?: string;
  /** True for the auto-generated no-op tint used on untinted groups. */
  isIdentity?: boolean;
  /** Group has a coherent hue; otherwise use the target hue directly. */
  groupHasHue?: boolean;
}

/** The exact, serialisable configuration sent to the image worker. */
export interface WorkerParameters {
  upscaleFactor: number | 'NS';
  denoiseRadius: number;
  edgeProtection: number;
  disablePostProcessing: boolean;
  disableRecoloring: boolean;
  disableScaling: boolean;
  palette: PaletteColor[];
  colorGroups?: ColorGroup[];
  /** Group ids that are disabled and should keep their original pixels. */
  disabledGroups?: string[];
  smoothingLevels: number;
  vertexInertia: number;
  alphaSmoothness: number;
  preserveTransparency: boolean;
  hasTransparency?: boolean;
  pixelArtConfig?: PixelArtConfig;
  recolorMode?: RecolorMode;        // 'palette' (default) or 'tint'
  tintOverrides?: Record<string, TintSettings>;  // For tint mode: group ID -> tint settings
  /** Spatial regions used to choose a group per pixel before colour fallback. */
  regions?: PixelRegion[];
  sourceWidth?: number;
  sourceHeight?: number;
}

export type WorkerMessage = {
  type: 'process';
  jobId: number;
  imageBitmap: ImageBitmap;
  parameters: WorkerParameters;
};

export interface CompressionReport {
  targetBytes?: number;
  sizeBytes: number;
  targetMet: boolean;
}

export type WorkerResponse = {
  type: 'complete' | 'progress';
  jobId: number;
  result?: Blob;
  compression?: CompressionReport;
  progress?: number;
  error?: string;
};

export interface AnalysisWorkerMessage {
  type: 'analyze';
  jobId: number;
  imageBitmap: ImageBitmap;
  distanceThreshold: number;
  extractColors: boolean;
  /** Let the worker choose a grouping threshold suited to the image. */
  autoThreshold?: boolean;
}

export interface AnalysisWorkerResult {
  groups: ColorGroup[];
  allGroups: ColorGroup[];
  totalSamples: number;
  width: number;
  height: number;
  hasTransparency: boolean;
  includedColors: boolean;
  /** Spatially connected regions derived from the colour groups. */
  regions: PixelRegion[];
  /** Source-resolution map: pixel index -> region label (0 = none). */
  labelMap?: Uint32Array;
  /** Higher-level colour-and-space features listed in the left bar. */
  features?: ImageFeature[];
  /** Threshold chosen by auto analysis, used to initialise the slider. */
  suggestedThreshold?: number;
  /** Recolour method best suited to this image's texture level. */
  suggestedMode?: RecolorMode;
}

export type AnalysisWorkerResponse = {
  type: 'complete' | 'progress' | 'error';
  jobId: number;
  result?: AnalysisWorkerResult;
  progress?: number;
  error?: string;
};

/* -------------------------------------------------------------------------- */
/* Debug / bug-reproduction snapshots                                          */
/* -------------------------------------------------------------------------- */

/** JSON-safe form of the editable group state (Sets become arrays). */
export interface SerializedGroupState {
  colorGroups: ColorGroup[];
  regions: PixelRegion[];
  manualLayerIds: string[];
  selectedInGroup: Record<string, string>;
  enabledGroupIds: string[];
  colorOverrides: Record<string, string>;
  tintOverrides: Record<string, TintSettings>;
  supergroups: Supergroup[];
}

/**
 * A self-contained snapshot of everything needed to reproduce an output:
 * the exact worker parameters, the image itself, and the full editable state.
 * Hand this file to a maintainer together with the bug report.
 */
export interface DebugConfig {
  schema: 'irodori-debug';
  version: 1;
  createdAt: string;
  appVersion: string;
  source: {
    fileName: string;
    isSvg: boolean;
    width: number | null;
    height: number | null;
    sizeBytes: number;
    /** SHA-256 of the original file bytes (hex), when the browser can compute it. */
    sha256?: string;
    /** Data URL of the exact source raster used for processing. */
    dataUrl: string | null;
    /** Raw SVG markup, present when the source is an SVG. */
    svgContent: string | null;
  };
  /** The exact object posted to the processing worker. */
  parameters: WorkerParameters;
  session: {
    recolorMode: RecolorMode;
    groupingDistance: number;
    fullColorList: ColorInstance[];
    totalSamples: number;
    features: ImageFeature[];
    imageDimensions: { width: number; height: number } | null;
    /** Legacy base64 label map from older exports; new exports rebuild it. */
    regionLabelMapBase64?: string;
    groupState: SerializedGroupState;
  };
}
