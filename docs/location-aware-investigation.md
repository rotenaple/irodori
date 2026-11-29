# Investigation: location-aware recolouring, manual shape adjustment, and scaling

Status: **investigation complete; acceleration, region model, and manual adjustment implemented.**
SVG element-level regions and region-aware Phase 2/3 representatives remain as follow-ups.
The raster label map now comes from the auto-detected parts themselves
(`buildFeatureRegions`), not exact palette colours; see
[docs/quality-plan.md §14](quality-plan.md#14-auto-part-detection-no-manual-painting).
Implementation notes are in [docs/quality-plan.md §10](/root/irodori/docs/quality-plan.md).

This document answers three questions:

1. Can the colour-only palette model be reworked into a location-aware system, and would that
   make texture-preserving tinting viable for complex graphics (anime-style art)?
2. How can manual adjustment be made possible and easy, both **by colour** and **by shape**?
3. What must be accelerated for images with much longer edge length and a much larger palette?

All line references are to the current tree at commit `b5fc491`.

---

## 1. What the current system actually is

### 1.1 The palette is a global colour histogram

Extraction is entirely colour-based and position-blind:

- `extractColorGroups` ([utils/colorUtils.ts:325](/root/irodori/utils/colorUtils.ts:325)) samples at most
  ~50 000 pixels (`step` at [line 335](/root/irodori/utils/colorUtils.ts:335)), builds
  `Record<hex, count>` and throws the coordinates away.
- `buildGroups` ([utils/colorUtils.ts:350](/root/irodori/utils/colorUtils.ts:350)) clusters colours by
  `getColorDistance` only. Two pixels with the same colour in opposite corners of the image land in
  the same group.
- The analysis worker returns only `groups`, `allGroups`, counts and dimensions
  ([types.ts:120](/root/irodori/types.ts:120)); no mask, bounding box, or pixel index is returned.
- The UI then **drops most of the palette**: `allGroups` is filtered at 1% in
  [colorUtils.ts:403](/root/irodori/utils/colorUtils.ts:403), filtered again at 0.25% and
  **capped at 10 groups** in [App.tsx:128–133](/root/irodori/App.tsx:128).
- Group IDs are derived from the most frequent member hex
  ([colorUtils.ts:371–374](/root/irodori/utils/colorUtils.ts:371)).

The recolor plan is also keyed purely by colour:
`RecolorPlan = Map<hex, RecolorPlanEntry>` ([utils/recolorPlan.ts:17](/root/irodori/utils/recolorPlan.ts:17)),
and SVG painting is a single `plan.get(sourceHex)` per paint attribute
([utils/svgRecolor.ts:171–188](/root/irodori/utils/svgRecolor.ts:171)).

**Consequence for anime-style art:** flat fills, hair highlights, cloth folds, skin shadows and line art
routinely reuse the same or near-identical colours in unrelated places. A colour-only group necessarily
assigns them one target. That is exactly the information a location-aware system would add.

### 1.2 The raster pipeline is *already partly spatial*

The worker does keep a per-pixel label map:

- `lowResIdxMap: Int16Array` is built in Phase 1
  ([imageProcessor.worker.ts:220, 238–256](/root/irodori/imageProcessor.worker.ts:220)).
- Phase 2 (`applyBleedGuard`, [utils/processing/bleedGuard.ts:62](/root/irodori/utils/processing/bleedGuard.ts:62))
  and Phase 3 ([imageProcessor.worker.ts:333–479](/root/irodori/imageProcessor.worker.ts:333)) operate on
  local 5×5 neighbourhoods of that map, not on global colour alone.
- The main thread also builds per-group pixel index lists in `buildHighlightMasks`
  ([utils/highlightMasks.ts:31–54](/root/irodori/utils/highlightMasks.ts:31)), cached in
  [ImageWorkspace.tsx:138–141](/root/irodori/components/ImageWorkspace.tsx:138).

So the missing piece is not "no spatial data exists" — it is that **spatial data is a transient
byproduct of colour lookup, is never exposed to the user, and is never editable**. The natural rework
is to promote that per-pixel label map into a first-class, persisted, user-editable region model, and
stop deriving it from colour at every Apply.

### 1.3 What "texture-preserving tinting" already does

`applyTintToRgb` ([utils/colorUtils.ts:124](/root/irodori/utils/colorUtils.ts:124)) preserves each
member's hue offset from the group base hue, plus lightness/saturation differences. `buildPalette`
([utils/paletteBuilder.ts:84–134](/root/irodori/utils/paletteBuilder.ts:84)) emits one palette entry per
source colour, leaving multi-colour groups untinted so the worker tints each member individually.
That is why folds and waves survive. The limit is **group membership**, not the tint math: if two
unrelated areas share a colour, they share a tint.

---

## 2. Proposed rework: regions as the atomic unit

### 2.1 Model

Add a spatial layer without deleting the colour layer. Colour groups become *colour classes*; regions
become the precise things that get recoloured.

```ts
interface PixelRegion {
  id: string;              // deterministic, stable across re-analysis
  colorGroupId: string;    // link to existing target/tint/enable controls
  memberHex: string;       // palette entry this region resolves to
  bbox: { x0: number; y0: number; x1: number; y1: number }; // WORKING resolution
  pixelCount: number;
  centroid: { x: number; y: number };
  spans: RleSpan[];        // compact mask: { y, x0, x1 } rows
}

interface RleSpan { y: number; x0: number; x1: number; }

interface ShapeSelection {
  id: string;
  tool: 'brush' | 'eraser' | 'rect' | 'lasso';
  spans: RleSpan[];
  createdAt: number;
}
```

Key choices and why:

- **Working-resolution coordinates.** The worker already rasterises at `computeWorkingDimensions`
  ([utils/processing/downscale.ts:22](/root/irodori/utils/processing/downscale.ts:22), 4096px cap).
  Storing masks on that same grid means Phase 1 can seed `lowResIdxMap` directly, with no resampling.
- **RLE spans, not a full bitmap.** Anime art has large flat regions with complex outlines: RLE is
  compact and trivially rasterisable into an overlay canvas. A `Uint32Array` region map (16 MB at
  2048²) is kept as the worker's fast index; RLE is the persisted/interchange form.
- **Deterministic IDs.** Current `group-${hex}` IDs cannot survive spatial regrouping. New IDs should
  come from a canonical scan-order label plus a colour signature, with an explicit migration map
  (old group id → new region ids) computed from overlapping member colours and bbox overlap. This is
  needed so changing the grouping slider does not silently discard manual edits — the same property
  `useGroupingDistance` provides today for the colour-only model.
- **Keep `ColorGroup` as the coarse control.** The target colour, tint, enable switch, supergroup and
  "preserve shading" settings all stay where they are. A region inherits its group's settings unless
  it has an explicit per-region override. This avoids redesigning the whole control panel.

### 2.2 Region extraction (analysis worker)

Replace/augment `extractColorGroups` with a bounded, spatial pass in `imageAnalysis.worker.ts`:

1. Decode to the working resolution (reuse `computeWorkingDimensions`).
2. Quantise colours to at most K (e.g. 256) prototypes using median cut or k-means in the existing
   perceptual space. **Bound K** — see §4.2: the current score loop is quadratic in unique colours.
3. Flood fill / connected components on the quantised label map (4- or 8-connectivity), merging
   neighbours whose colour distance is below `distanceThreshold`.
4. Discard/merge specks by area and shared boundary length; compute `bbox`, `centroid`, `spans`.
5. Cluster the resulting regions by colour to rebuild the familiar `ColorGroup` list for the UI.
6. Return `regions` in `AnalysisWorkerResult` **as transferable typed arrays** (bbox/count/centroid
   arrays plus a packed span buffer), not as thousands of JS objects.

Flood fill and region merging are linear in the working pixel count and should run in the existing
analysis worker with progress messages; no new worker is required. SLIC-style superpixels would be a
later refinement for gradients, but flood fill is deterministic and reuses `perceptualDistSq`.

### 2.3 Recoloring against regions

- Phase 1: seed `lowResIdxMap` from the region map; only pixels outside any region (or mismatch
  cases) fall back to colour lookup. This removes the nearest-colour LUT from the hot path for the
  vast majority of pixels.
- Phase 2/3 keep their local neighbourhood logic, but switch distance/scoring from *group
  representative colour* to *region representative colour*. Today the representative is a plain
  unweighted RGB average ([paletteIndex.ts:124–142](/root/irodori/utils/processing/paletteIndex.ts:124));
  for anime flat fills plus tiny highlights that average can be a colour that never appears, which
  weakens the triangle test at [imageProcessor.worker.ts:394–395](/root/irodori/imageProcessor.worker.ts:394).
  Per-region representatives are real observed colours and also let long thin outlines be handled as
  their own regions.
- Per-region target = inherited group target/tint + optional region override; `preserveShading`
  continues to transfer the member offset.
- SVG: raster region masks do not apply. The equivalent is **element-level** regions: `recolorSvg`
  already enumerates every element ([utils/svgRecolor.ts:277](/root/irodori/utils/svgRecolor.ts:277)), so
  attach stable element indices and allow per-element plan overrides while preserving the existing
  sanitisation and geometry checks.

---

## 3. Manual adjustment: by colour and by shape

### 3.1 Already available (colour)

- Magnifier click adds a colour as a manual layer ([App.tsx:749](/root/irodori/App.tsx:749),
  [ImageWorkspace.tsx:321–325](/root/irodori/components/ImageWorkspace.tsx:321)).
- Drag a member between groups or into a new group
  ([ColorGroupCard.tsx:390–456](/root/irodori/components/ColorGroupCard.tsx:390)).
- Merge groups, edit source/target colours, tint dialog, "Highlight this Group"
  ([ColorGroupCard.tsx:265–272](/root/irodori/components/ColorGroupCard.tsx:265)).

### 3.2 Add: colour-based selection with feedback

- Clicking a magnified pixel should **select all regions containing that source colour**, not only
  create a manual layer. Reuse `buildHighlightMasks`' `colorToGroup` + `groupIndices` to show a count
  badge ("247 px in 6 regions") and preview the highlight before committing.
- Add an eyedropper for the *target* colour from any pixel of the original or processed image.
- Keep the existing drag/merge/tint flows; they now operate on the regions belonging to the group.

### 3.3 Implemented: structure-aware adjustment

A pixel brush was tried first and rejected: a round mask does not respect edges and requires far too
much precision. The implemented version instead transfers the analysis worker's region label map to
the UI and makes **whole detected shapes** the unit of selection:

- **Pick shape** — click anywhere inside a shape; the entire connected region is selected. Hovering
  shows that region's id and pixel count before you click.
- **Brush / Eraser** — a rough stroke collects every region it touches; the tolerance controls the
  hit radius, not a painted pixel circle. There is no need to trace outlines accurately.
- **Detail** — paints raw pixels, for pixels that belong to no region or need per-pixel control.
- **Unassigned** — a colour-tolerant wand that flood-fills leftover pixels (antialiasing, folds,
  texture) that exact-colour region extraction could not claim. They become an editable region.
- Rectangle and lasso were removed: once whole-shape snapping exists they only re-select regions
  that Pick / Similar already cover.
- **Region list** and **Similar** — pick a detected shape by name, or select all shapes sharing the
  current selection's colour groups.
- **Assign / New group** replace the source regions, so reassignment never leaves overlapping
  definitions that the worker's first-wins rasterisation could resolve incorrectly.
- Every action is a single history commit, and the overlay highlights exactly the affected pixels.
- The numeric control is contextual: **Hit radius** (how far a Brush stroke reaches, never changing
  shape boundaries), **Brush size** (Detail brush diameter), or **Colour match** (how varied the
  leftover pixels the Unassigned wand will cross). The old single "Tolerance" label was ambiguous.
- `ColorGroup` gained `regionIds`, so a group now owns its shapes. **New group from selection**
  samples the actual source colours of the selected pixels and builds a real group with swatches
  and pixel counts; **Assign** transfers shape ownership and merges those colours into the target
  group. Group cards show a `shapes · px` badge.

Colour selection (magnifier) and shape selection both produce the same `ShapeSelection`, so there is
one commit path for the worker.

---

## 4. Acceleration: measured bottlenecks

Measurements below use the **real functions** from this repo, bundled with esbuild and run under
Node 22 on this device. They are absolute numbers for this machine; the important part is the scaling.

### 4.1 `buildNearestColorLut` is O(32³ × palette size)

[utils/processing/nearestColorLut.ts:12–42](/root/irodori/utils/processing/nearestColorLut.ts:12) scans
the entire palette for each of 32 768 quantised cells, and is called on every Apply
([imageProcessor.worker.ts:225](/root/irodori/imageProcessor.worker.ts:225); also 107 for pixel art):

| palette entries | before | after (k-d tree) |
|---:|---:|---:|
| 50 | 100 ms | 86 ms |
| 200 | 223 ms | 66 ms |
| 1 000 | 1 262 ms | 118 ms |
| 3 000 | 3 804 ms | 162 ms |
| 5 000 | 6 468 ms | **172 ms (38×)** |

Anime-style art with a large palette used to turn a sub-100 ms step into a multi-second step before
any pixels were processed. The k-d-tree implementation is exact (the unit test compares the full
32³ LUT against a brute-force build) and uses a previous cell's answer as a search hint.

**Implemented fix:** an exact k-d tree over the palette
([colorKdTree.ts](/root/irodori/utils/processing/colorKdTree.ts)) answers each cell query with a
handful of distance calculations. The same tree also serves per-group member lookup. The earlier
voxel-bucket proof of concept is retained at
[docs/benchmarks/bucketed-nearest-poc.ts](/root/irodori/docs/benchmarks/bucketed-nearest-poc.ts)
for comparison, but the k-d tree was chosen because it is exact and faster end to end. Memoising
the LUT by palette signature remains a possible further optimisation for repeated Applies.

### 4.2 Grouping is quadratic in unique colours

`buildGroups` scores every member against every other member
([colorUtils.ts:386–399](/root/irodori/utils/colorUtils.ts:386)) — O(Σ members²):

| unique colours | groups | before | after |
|---:|---:|---:|---:|
| 2 000 | 50 | 175 ms | 164 ms |
| 10 000 | 65 | 2 151 ms | 319 ms |
| 30 000 | 68 | 27 951 ms | 922 ms |
| 50 000 | 70 | 95 070 ms | **1 568 ms (60×)** |

With the 50 000-sample cap this is the realistic worst case for a detailed illustration.

**Implemented fix:** score members exactly for small groups and against the 64 most frequent
"anchor" colours for large groups, giving O(64 × members) instead of O(members²). Median-cut
quantisation before grouping remains a possible further improvement.

### 4.3 Per-edge-pixel member scan is linear in group size

`nearestPaletteInGroup` ([utils/processing/paletteIndex.ts:37–62](/root/irodori/utils/processing/paletteIndex.ts:37))
scans every member of the target group for every reassigned edge pixel. 120 000 edge pixels:

| members in group | before | after (per-group k-d tree) |
|---:|---:|---:|
| 10 | 86 ms | 123 ms |
| 100 | 461 ms | 633 ms |
| 500 | 2 132 ms | 1 416 ms |
| 1 500 | 14 300 ms | **3 815 ms (3.7×)** |

Long, intricate outlines produce exactly this combination of many edge pixels and large groups.
Small groups pay a little tree overhead; large groups win substantially. Per-`(groupKey, packedRgb)`
memoisation could improve the small-group case further.

### 4.4 Highlight masks block the main thread

`buildHighlightMasks` ([utils/highlightMasks.ts:31](/root/irodori/utils/highlightMasks.ts:31)) runs in a
`useMemo` on every group change ([ImageWorkspace.tsx:138](/root/irodori/components/ImageWorkspace.tsx:138)):

| image | before | after |
|---:|---:|---:|
| 512² | 39 ms | 26 ms |
| 1024² | 125 ms | 36 ms |
| 2048² | 416 ms | **132 ms (3.2×)** |

A dense quantised colour→group lookup replaces most per-pixel Map lookups; ambiguous cells fall
back to the exact Map. Moving mask construction into the analysis worker remains an option.

### 4.5 Baseline

`perceptualDistSq` ([utils/processing/distance.ts:6](/root/irodori/utils/processing/distance.ts:6))
handles ~27 M calls/s (1 M calls in 36.8 ms). The algorithms above issue tens of millions of calls;
the cost is the number of calls, not the per-call math.

### 4.6 Test gap

The only LUT budget test ([nearest-color-lut.test.ts:27–42](/root/irodori/tests/unit/processing/nearest-color-lut.test.ts:27))
uses **100 colours** and a 5 s limit, so it passes comfortably while P=1 000 takes 1.3 s and P=5 000
takes 6.5 s. Budgets must be added at realistic palette sizes, together with edge-length fixtures.

---

## 5. Recommended sequencing

1. ~~**Characterise first.**~~ Partly done: LUT budget test raised to 1 000 colours, k-d-tree and
   region unit tests, two new E2E tests. An dedicated anime-style fixture is still desirable.
2. ~~**Accelerate before restructuring** (§4.1–4.4).~~ Done.
3. ~~**Introduce `PixelRegion`** in the analysis worker~~ Done: exact-colour connected components,
   deterministic ids, RLE spans, stable group ids across `RECOMPUTE` (group ids are preserved).
4. ~~**Seed `lowResIdxMap` from regions** in Phase 1~~ Done; all original E2E quality assertions
   (including the wavy Union Jack) still pass. Switching Phase 2/3 scoring to region
   representatives is still open.
5. ~~**Add shape tools + colour selection**~~ Done in `ImageWorkspace`, with a region picker and
   one undo entry per commit.
6. **SVG element-level regions** remain open; the SVG recolor plan is still paint/hex keyed.

Risks to watch: mask memory at large working sizes (8 MB per 2048² Uint16 map — acceptable); ID
stability across re-analysis; user confusion between colour classes and precise regions (make the
UI language explicit); Phase 3's fixed 5×5 window may need retuning for long thin outlines; and SVG
needs its own, element-based equivalent rather than reusing raster masks.

## 6. Bottom line

The rework is feasible and mostly additive: the worker already carries a per-pixel label map, the UI
already caches per-group pixel indices, and the tint math already preserves within-group variation.
The real blockers for complex art are (a) the 10-group cap and colour-only identity, (b) no editable
spatial selection, and (c) three super-linear hot paths that turn a larger palette into a 1–95 second
job. Fixing the hot paths first is the lowest-risk way to unlock the rest.

---

## Appendix: reproducing the measurements

The benchmark sources are checked in at [docs/benchmarks/palette-and-edge-scaling.ts](/root/irodori/docs/benchmarks/palette-and-edge-scaling.ts)
and [docs/benchmarks/grouping-and-masks.ts](/root/irodori/docs/benchmarks/grouping-and-masks.ts).
They call the real production functions. Bundle with the repo's esbuild and run with Node:

```sh
node_modules/.bin/esbuild docs/benchmarks/palette-and-edge-scaling.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/bench-palette.mjs --log-level=error
node /tmp/bench-palette.mjs

node_modules/.bin/esbuild docs/benchmarks/grouping-and-masks.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/bench-grouping.mjs --log-level=error
node /tmp/bench-grouping.mjs
```

The first run takes a few minutes at the largest sizes. Numbers in §4 were produced with these exact
commands on this device. The bucket proof of concept is run the same way:

```sh
node_modules/.bin/esbuild docs/benchmarks/bucketed-nearest-poc.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/bench-bucket.mjs --log-level=error
node /tmp/bench-bucket.mjs
```
