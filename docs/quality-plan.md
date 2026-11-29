# Irodori quality plan

Status: **Phases 0–6 complete; Phase 7 and auto-part hardening in progress.** See the progress log at the end.

## Progress log

Implemented since the first review:

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run check` are green.
- Added Vitest, fast-check, Testing Library, ESLint, Prettier, and a CI workflow.
- Added 112 unit/property/integration tests covering color math, tint shortest-path, transparent extraction, SVG DOM extraction/recolor/ID preservation, `currentColor`/4-digit hex, palette indexing, pixel-art majority sampling, group operations, supergroup invariants, bleed-guard border preservation, picker curves, the color picker, worker job/stale-result handling, large-image analysis performance, overlay-mask performance, modal focus behavior, axe accessibility checks, undo/redo history, keyboard/mobile group actions, grouping-distance regroup logic, working-dimension calculation, nearest-color LUT, and compression reporting.
- Fixed shortest-path hue interpolation in the single shared tint function.
- Fixed transparent-pixel extraction.
- Replaced regex SVG recoloring with DOM-based, paint-only recoloring + sanitization.
- Added a shared `RecolorPlan` used by SVG export (and ready for the raster path).
- Fixed palette/group indexing and Phase 2 border corruption in the worker.
- Made per-member tint survive palette lookup and edge/refinement passes.
- Implemented true majority-color pixel-art downsampling.
- Extracted merge/move/recompute/remove into a pure, tested `groupOperations` module with invariant checks.
- Added single-membership supergroup operations.
- Grouping-threshold changes now regroup the extracted colors instead of re-reading the image and wiping state.
- Fixed color-picker hex editing and RGB/HSL synchronization.
- Fixed object-URL leaks, drag-color-to-group wiring, source swatch display, dead props/state, favicon path, stale import map, undefined CSS classes, and the Tailwind CDN.
- Added per-group tint UI.
- Added worker job IDs, phase progress messages, a progress bar, cancel support, and stale-result rejection (`JobGuard`).
- Added a Playwright E2E suite covering raster upload → palette edit → apply → PNG download, SVG upload → palette edit → apply → SVG download with ID preservation, and mocked-worker progress/cancel. Wired Chromium install + E2E into CI.
- Moved raster color extraction and the full-image alpha scan into a dedicated `imageAnalysis.worker.ts`; App no longer calls `getImageData` or scans pixels on the main thread for uploads.
- Added a 2048×2048 analysis performance regression test with a sampling bound and 5s budget.
- Precomputed per-group pixel-index masks for the highlight overlay; hovers now walk only matching pixels instead of scanning the full image.
- Reuse the overlay `ImageData` buffer and removed per-frame magnifier `getImageData`; magnifier pixels are read from cached `Uint32Array` data.
- Added a 2048×2048 highlight-mask performance regression test.
- Added a shared modal accessibility hook: initial focus, Tab/Shift+Tab trapping, Escape handling, and focus restoration.
- Added proper dialog semantics/labelled titles to both modals and WCAG axe checks for the color picker and tint modal.
- Added `useGroupHistory`/`historyReducer` with a 100-entry undo stack, redo branching/reset semantics, keyboard shortcuts (Ctrl/Cmd+Z, Shift+Z, Y), Undo/Redo UI, and E2E coverage.
- Split group-card rendering into `components/ColorGroupCard.tsx` and supergroup rendering into `components/SupergroupCard.tsx`; card-local UI state moved into the cards. `ControlPanel` dropped from ~1266 to ~869 lines.
- Made group actions available on every device with keyboard-accessible menus for merge, create/add supergroup, highlight, and ungroup.
- Turned color swatches into accessible buttons with a “Move to…” group menu, covering mobile move-to-group and the keyboard alternative to drag-and-drop.
- Extracted Output Size, Cleanup & Quality, Transparency, Pixel Art, and Color Mapping into `components/control-panel/*`; `ControlPanel` is now ~220 lines.
- Extracted grouping-threshold/regroup logic into `hooks/useGroupingDistance.ts` with tests.
- Added Tailwind design tokens for ink/muted/accent/surfaces, compact type steps, and panel/control/tight spacing; applied them across the UI.
- Added a global `:focus-visible` outline using the accent token and removed `outline-none` overrides.
- Raised the smallest arbitrary text sizes through the new type tokens (8→9px, 9→10px, 10→11px).
- Removed hover-revealed secondary actions: the actions menu is touch-only (drag covers the same actions on desktop). A single editor button opens the colour picker in Palette mode and the tint dialog in Tint mode.
- Tinting preserves each pixel's chroma magnitude, so neutrals stay neutral without a separate mode. The old `includeAchromatic` flag and checkbox were later removed entirely.
- Edge reassignment now picks the nearest palette member of the target group (`nearestPaletteInGroup`) instead of the group's first member, which removes arbitrary shade jumps at boundaries in tint mode.
- Phase 3 no longer snaps blended edge pixels fully to 0/1; it keeps a small residual blend, reducing jagged edges when target colours are far apart.
- Tint mode uses per-member tints only for genuinely multi-colour groups; single-colour groups get an absolute recolour target.
- Swatch preview reduced from two rows to one by default.
- Added working-resolution pre-downscaling (~2x output, 4096px cap) before the raster color/edge pipeline.
- Replaced RGB-only grouping distance with a hue-aware cylindrical distance; dark red and dark blue no longer merge at high thresholds (tested with the user's wavy Union Jack at grouping 85).
- Added a "Preserve Shading" toggle (default on) that remaps every group member from the representative-to-target transform instead of flattening the group, keeping folds/waves after recoloring.
- Extracted palette construction into `utils/paletteBuilder.ts` so per-member targets are testable.
- Added a real wavy Union Jack E2E fixture that recolors the red cross green at grouping 85 and asserts no blue patches, correct recoloring, and preserved shading levels.
- Enforced a single global recolour method: a Palette/Tint mode switch disables the other method's controls, `buildPalette` never emits targets in tint mode, and `buildEffectiveTints` supplies identity tints for groups without tint settings so they stay unchanged.
- Investigated perceptual (Oklab) shading transfer. It preserved offsets mathematically but clipped bright folds to lime-white on the real flag, so the visually correct HSL offset transfer was kept. Added a quantitative untouched-area check instead: white regions of the wavy flag must have mean channel error below 6/255 after Apply.
- Extracted compression into a testable module with explicit target-miss reports; transparent output never falls back to JPEG.
- Added unit/performance tests for downscaling, LUT accuracy/build time, and compression reporting.
- Added SVG `currentColor` inheritance and 4-digit-hex extraction/recolor coverage.
- Phase 3 now uses generation-stamped touched-key arrays, removing two full `fill(0)` passes per output pixel.
- Fixed auto part detection: the feature grower treated its tolerance as a squared distance, so the default of 20 was an effective distance of ~4.5 and split shaded parts into dozens of shards. Tolerance is now a true perceptual distance, chosen from image texture (16 flat → 22 shaded); detected parts are the same regions the worker recolours; soft same-group fragments merge while strong edges and remnants stay separate; cross-group boundary pixels stay out of worker regions so palette mode still snaps edges. Clicking a part is the default interaction, with brush/detail/unassigned/eraser moved behind **Correct**. See §14.

## 1. Baseline

Environment:

- Node.js `22.23.2`, npm `10.9.8`
- `npm install`: succeeds (118 packages)
- `npm run typecheck`: now passes
- `npm run lint`: now passes
- `npm test`: 131 tests passing across 26 files
- `npm run test:e2e`: 6 Playwright tests passing (raster, SVG, wavy-flag shading/untouched-area fidelity, method exclusivity, undo/redo, progress/cancel)
- `npm run build`: now passes
- `npm audit`: **0 vulnerabilities** after an isolated `npm audit fix` (Vite now 6.4.6).

First baseline fix applied:

- [App.tsx:371](../App.tsx) had `return prev;` outside a state updater. `tsc` caught it. Changed to `return;`.
- Added `npm run typecheck`, `npm run check`, and made `npm run build` type-check first.

Current size:

| File | Lines |
|---|---:|
| `App.tsx` | 966 |
| `components/ControlPanel.tsx` | 1235 |
| `components/ImageWorkspace.tsx` | 778 |
| `imageProcessor.worker.ts` | 568 |
| `utils/colorUtils.ts` | 565 |
| `components/ColorPickerModal.tsx` | 444 |
| `components/TintModal.tsx` | 272 |
| total | ~5485 |

There are no tests, no lint config, and no CI.

---

## 2. Quality goals

The project is not "done" when it merely compiles or throws no error. For each feature we need evidence that it produces the intended result.

Definition of done for this quality pass:

1. **Behavior is specified.** Each feature has a short written contract: inputs, outputs, edge cases, and what "good output" means.
2. **State invariants hold.** A group cannot be in two supergroups, enabled IDs always exist, overrides always reference live layers, totals match members, and no operation leaves stale IDs.
3. **Deterministic output.** Same input + same settings produces the same palette, mapping, and pixels. Random IDs must not affect behavior.
4. **High-quality output is measured.** Tests check palette fidelity, recolor accuracy, edge quality, tint correctness, SVG preservation, alpha handling, compression, and performance, not just "no exception".
5. **Duplication is removed.** One tint implementation, one color-distance implementation, one palette/recolor-plan builder, one group model.
6. **Tooling gates regressions.** `typecheck`, lint, unit tests, integration tests, build, and a small E2E suite run in CI.
7. **UI is consistent.** Shared spacing, type scale, color tokens, button states, modal behavior, and mobile behavior.
8. **Accessibility is baseline-compliant.** Dialogs, labels, keyboard operation, focus states, and reduced motion.

---

## 3. Feature audit

Each feature is assessed as: **intended behavior → current implementation → main risk → how to test quality**.

### 3.1 Upload and format detection

- Intended: accept raster and SVG, reset all dependent state, detect transparency, handle large files sanely.
- Current: `App.tsx:100-138`, `App.tsx:140-228`; `FileReader` data URLs, SVG read twice (text + data URL), no size/dimension cap, no error path for decode failure.
- Risks: double extraction race for SVG, huge canvas memory, stale processed object URLs, no file validation.
- Quality tests: upload PNG/JPG/SVG/WebP; assert format detection, dimensions, reset of palette/supergroups/tint/overrides, no stale object URL, graceful failure for corrupt/huge files. E2E with real file input.

### 3.2 Raster color extraction and grouping

- Intended: sample image, count colors, group perceptually similar colors, choose a representative per group, expose significant groups.
- Current: `utils/colorUtils.ts:325-448`; string-keyed frequency map, distance to first member, O(n²) representative scoring, main-thread execution, alpha ignored, 1% threshold in utils vs 0.25% + `slice(0,10)` in `App.tsx:185-196`.
- Risks: transparent pixels become black; slow/freezing on complex images; grouping threshold semantics inconsistent; groups beyond 10 silently absorbed.
- Quality tests: synthetic images with known color areas and transparency; expected group count, membership, representative, percentages; transparent pixels excluded; grouping threshold monotonicity (higher threshold → fewer/equal groups); runtime budget on 512/1024/2048 images.

### 3.3 SVG color extraction

- Intended: find paint colors in SVG, group them, expose them like raster colors.
- Current: `utils/colorUtils.ts:343-385`; regex over raw text for 3/6-digit hex, comma `rgb()`, and named colors in a few attributes.
- Risks: counts colors in gradients/IDs/CSS selectors, misses 4/8-digit hex, `rgba()`, space-separated `rgb()`, `hsl()`, `currentColor`, CSS classes; `totalSamples` is occurrence count, so percentages are not area-based.
- Quality tests: SVG fixtures with attributes, `style`, `<style>` CSS, gradients, `currentColor`, alpha hex, named aliases (`cyan`, `grey`); expected extracted set and counts; no IDs/selectors counted as paint.

### 3.4 Group model and palette derivation

- Intended: each group has members, a source/representative, an optional target override, enabled/disabled state, optional tint; the palette maps source colors to target colors.
- Current: `ColorGroup`, `manualLayerIds`, `selectedInGroup`, `colorOverrides`, `tintOverrides` in `App.tsx`; palette built in `App.tsx:544-585`; worker rebuilds its own view.
- Risks: five parallel maps can disagree; manual layers are special-cased; disabled groups are absorbed into nearest enabled group; tinted groups flatten; stale IDs after re-extraction.
- Quality tests: selector tests for palette derivation; invariants for state; exact expected palette for known groups; disabled-group preservation; explicit override > tint > default precedence; tinted multi-member group preserves each member's target.

### 3.5 Manual layers

- Intended: add a color that is not tied to extracted members; optionally convert it into a real group by moving colors into it.
- Current: `manualLayerIds` + `selectedInGroup`, synthetic members in `moveColorToGroup`/`mergeGroups` (`App.tsx:230-507`), separate rendering branch in `ControlPanel`.
- Risks: ghost manual layers after merge, missing cleanup, duplicated member colors, inconsistent total counts.
- Quality tests: add/remove; merge manual→manual, manual→regular, regular→manual, regular→regular; assert no ghost IDs, no duplicate members, correct totals and enabled state.

### 3.6 Merge, move, split, recompute

- Intended: merge groups, move a color between groups, split a color into a new group, recompute assignment from representatives.
- Current: large hand-written branches in `App.tsx:230-542`; cleanup duplicated per branch; `newRepresentative` assigned inside a state updater; supergroup cleanup skipped on early returns; moving a group's representative does not recalculate source representative/base hue.
- Risks: stale overrides, stale supergroup membership, stale enabled IDs, inconsistent totals, React StrictMode double-updater effects.
- Quality tests: pure reducer tests for every action and combination; invariant checker after each action; property-based random action sequences; explicit regression tests for early-return and manual-layer cases.

### 3.7 Supergroups

- Intended: group multiple color groups under a shared label and optional tint.
- Current: `Supergroup` in `types.ts`; creation/ungroup in `ControlPanel.tsx:213-232`; supergroup tint in `App.tsx:854-960`.
- Risks: a group can be added to multiple supergroups; no rename/delete; supergroup cleanup only in one merge path; tint writes derived colors into `colorOverrides`.
- Quality tests: single-membership invariant, disband rule (<2 members), rename/delete, tint precedence, cleanup after group deletion/merge/move/recompute.

### 3.8 Tint mode

- Intended: shift hue, saturation, and lightness per group/supergroup, with adjustable force, preserving texture inside a group.
- Current: three different implementations:
  - `utils/colorUtils.ts:146-180` (`applyTintToHex`)
  - `components/TintModal.tsx:72-83` (`applyTintToColor`)
  - `imageProcessor.worker.ts:21-32` (`applyTintRGB`)
  - plus supergroup tint writes `colorOverrides` in `App.tsx:874-894`.
- Risks: preview/output mismatch; flattening multi-member groups; hue wrap goes the long way at partial force; removing tint wipes manual overrides; per-group tint UI is unreachable (only supergroups call `setTintModalGroupId`).
- Quality tests: one shared tint function; hue shortest-path at force 50; monotonic force; saturation/lightness clamping; achromatic policy; texture variance preserved; preview equals output pixel-for-pixel; removing tint restores prior state exactly.

### 3.9 Raster pipeline: denoise

- Intended: remove grain/compression artifacts while preserving edges.
- Current: `applyMedianFilter` in `utils/colorUtils.ts:266-318`, called in worker for `denoiseRadius > 0`.
- Risks: per-pixel full sort in a large window; edge behavior; alpha handling; no quality metric.
- Quality tests: synthetic salt-and-pepper noise; expected median result; edge preservation metric; runtime budget for radius 1-3; alpha unchanged.

### 3.10 Raster pipeline: edge protection, corner protection, smoothing

- Intended: tighten boundaries, preserve vertices, anti-alias edges.
- Current: Phase 2 “sparse bleed guard” and Phase 3 reconstruction in `imageProcessor.worker.ts:272-561`, controlled by `edgeProtection`, `vertexInertia`, `smoothingLevels`.
- Risks: 1px border corruption because `tempIdxMap` starts at zero and borders are never written; group/palette index mapping; per-pixel object allocation; O(k³) candidate elimination; no ground-truth tests.
- Quality tests: synthetic hard-edge shapes, anti-aliased edges, low-contrast edges, checkerboards; assert border unchanged, no bleed across known boundaries, monotonic smoothing behavior, and runtime budgets. Extract pure stages so they are testable without a worker.

### 3.11 Transparency and alpha

- Intended: preserve or remove transparency, optionally smooth alpha edges.
- Current: `preserveTransparency`, `alphaSmoothness`; extraction ignores alpha; worker samples native alpha and applies a sigmoid LUT.
- Risks: transparent pixels extracted as colors; disabling preservation produces opaque black; semi-transparent pixels recolored without compositing; compression may drop alpha.
- Quality tests: fully transparent, semi-transparent, and opaque regions; expected alpha output; no colored fringes; matte policy; compression preserves alpha.

### 3.12 Scaling and NationStates compression

- Intended: fit NS dimensions and target file size, with automatic compression.
- Current: `targetUpscale` in worker; `intelligentCompress` tries PNG, GIF, JPEG; target 150 KiB.
- Risks: JPEG destroys transparency; GIF usually unsupported by `convertToBlob`; binary search can return a larger PNG; pixel-art output can exceed max dimensions; no user feedback when target is missed.
- Quality tests: output dimensions; file size; alpha preserved; visual difference (SSIM/ΔE) within threshold; explicit failure/report when target cannot be met.

### 3.13 Pixel-art mode

- Intended: reduce to a grid of pixels by sampling the majority color per block, with adjustable block size/offset and optional grid overlay.
- Current: `imageProcessor.worker.ts:70-179`; `drawImage` with `imageSmoothingEnabled = false` (nearest neighbor), integer upscale, optional recolor.
- Risks: UI claims majority but implementation is nearest; small block sizes can exceed target output; tint flattening; grid/offset mismatch.
- Quality tests: synthetic blocks with known majority colors; expected majority output; offset alignment; integer scale; output dimension cap; grid overlay alignment.

### 3.14 SVG recolor and export

- Intended: recolor SVG paint values using the same palette plan as raster, keep vector geometry, download valid SVG.
- Current: `utils/colorUtils.ts:450-535`; global regex replacement; no default palette mapping; ignores enabled/disable; corrupts IDs/CSS selectors; misses alpha hex and modern color syntax; no sanitization.
- Risks: default Apply is a no-op; broken references; invalid SVG; scripts/external refs survive.
- Quality tests: DOM equality except paint values; `id`/`url(#...)`/CSS selectors unchanged; default consolidation works; disabled groups unchanged; alpha hex preserved; sanitization removes scripts/event handlers/external refs; output re-parses as valid XML.

### 3.15 Color picker

- Intended: pick from sampled palette or full spectrum; edit hex/RGB/HSL; show named palette swatches.
- Current: `ColorPickerModal.tsx`; perceptual hue/lightness curves; cached gradients.
- Risks: hex input is controlled by computed value and rejects partial input; HSL edits do not update RGB, so mode switching is stale; duplicated perceptual functions in `gradientCache.ts`; no keyboard/focus trap.
- Quality tests: type a hex character-by-character; 3/6-digit input; RGB↔HSL round-trip; mode switching preserves color; sampled palette order/percentages; keyboard operation.

### 3.16 Magnifier and highlight overlay

- Intended: inspect pixels, sample a color, highlight a color/group on the image.
- Current: `ImageWorkspace.tsx`; magnifier reads `getImageData(1,1)` per animation frame; overlay scans the full image and builds a full `ImageData` on every hover/group change.
- Risks: jank on large images; stale cache when switching tabs; no SVG highlight; accessibility.
- Quality tests: sampled pixel/hex correctness; locked magnifier position; overlay mask matches exact pixels/group members; performance budget on 2048px images.

### 3.17 Download and export

- Intended: download processed PNG/JPEG/SVG with a sensible filename.
- Current: `App.tsx:715-735`; object URLs not revoked.
- Risks: memory leak; stale download; missing extension/type edge cases.
- Quality tests: filename/extension by MIME type; downloaded bytes parse; object URL revoked on replace/unmount.

### 3.18 Responsive and mobile behavior

- Intended: usable on phone and desktop, including touch alternatives for drag-and-drop.
- Current: responsive Tailwind classes; touch popups for group merge/new group; no “move color to existing group” on touch.
- Risks: advertised drag behavior unavailable on touch; overlapping popups; tiny 9-10px text.
- Quality tests: Playwright mobile viewport; every desktop action has a touch path; no horizontal overflow; tap targets ≥44px; modal scroll/focus.

### 3.19 UI state consistency

- Intended: source/target/tint/enabled state is reflected everywhere.
- Current: group card displays `representativeHex` rather than `selectedInGroup`, so changing the source color does not update the swatch; tinted color is shown as an override; dead state (`selectedGroupIds`, `mobilePopup`) and dead props remain.
- Risks: user edits appear not to apply; duplicate/inconsistent controls.
- Quality tests: after changing source, card/header/preview/palette all show the same color; after tint, target and preview agree; dead controls removed.

---

## 4. Test strategy

### 4.1 Test pyramid

1. **Unit tests** for pure functions and domain logic.
2. **Property-based tests** for invariants and round-trips.
3. **Golden/characterization tests** for image and SVG output.
4. **Integration tests** for React state and worker protocol.
5. **E2E tests** in a real browser for upload → edit → apply → download.
6. **Visual regression** for UI and processed output.
7. **Performance tests** with explicit budgets.

### 4.2 Tooling

- **Vitest** for unit/property/integration tests.
- **fast-check** for property-based tests.
- **happy-dom** or **jsdom** for component tests; use the real browser where canvas/worker behavior matters.
- **@testing-library/react** and **@testing-library/user-event**.
- **Playwright** for E2E, canvas, worker, download, and mobile viewport.
- **pixelmatch** and/or **sharp** for image diffs; **pngjs** for fixture generation.
- **axe-core** for accessibility checks.
- **ESLint** with `@typescript-eslint` and `react-hooks`; **Prettier**.
- **GitHub Actions** running typecheck, lint, unit, build, and a focused E2E job.

### 4.3 Test layout

```text
tests/
  unit/
    color/
      conversions.test.ts
      tint.test.ts
      distance.test.ts
    extraction/
      raster.test.ts
      svg.test.ts
    grouping/
      operations.test.ts
      invariants.test.ts
    processing/
      palette-cache.test.ts
      bleed-guard.test.ts
      reconstruction.test.ts
      pixel-art.test.ts
      compression.test.ts
  property/
    color-roundtrip.test.ts
    reducer-invariants.test.ts
  golden/
    svg/
      *.svg + *.expected.svg
    raster/
      *.png + expected metrics
  integration/
    upload-flow.test.tsx
    group-editing.test.tsx
    tint-flow.test.tsx
  e2e/
    upload-apply-download.spec.ts
    mobile.spec.ts
```

### 4.4 Quality assertions, not smoke tests

Every feature test should assert at least one of:

- **Exact expected value** (palette entry, target hex, dimensions, alpha).
- **Invariant** (no stale IDs, one supergroup per group, totals match members).
- **Metric** (ΔE color error, SSIM, edge mismatch %, runtime, memory).
- **DOM/structural equality** (SVG geometry and references preserved).
- **Monotonicity** (higher threshold → no more groups; higher force → closer to target hue).
- **Determinism** (same input twice → identical output).

### 4.5 Concrete quality metrics

| Area | Metric | Target |
|---|---|---|
| Palette extraction | Expected groups/colors found | 100% on synthetic fixtures; ΔE ≤ 2 for known colors |
| Palette extraction | Transparent pixels excluded | 100% |
| Grouping | Monotonic group count | Non-increasing as threshold rises |
| Recolor | Known flat-color pixels mapped correctly | 100% |
| Recolor | Boundary mismatch on synthetic shapes | ≤1% of boundary pixels |
| Edge guard | Image border unchanged | 100% |
| Tint | Hue error at force 100 | ≤1° |
| Tint | Hue path at force 50 across 0/360 | Shortest path |
| Tint | Texture preservation | Variance within 5% of input for multi-member group |
| SVG | IDs, `url(#...)`, CSS selectors, geometry | Unchanged |
| SVG | Paint values | Exact expected |
| SVG | Sanitization | No script/event/external refs |
| Pixel art | Majority-color blocks | 100% on synthetic blocks |
| Compression | Target file size | ≤ target when achievable; explicit failure otherwise |
| Compression | Alpha preserved | 100% for transparent fixtures |
| Performance | Main-thread block during extraction | <50 ms per chunk |
| Performance | 1024px Apply in worker | Budget set per device; test relative regression |
| State | Invariants after random action sequence | 100% |

### 4.6 Characterization tests before refactors

Before changing the state model, add tests that capture current high-level behavior on fixtures:

- A flat 2-color PNG → expected palette and output.
- A transparent PNG → expected alpha and no black group.
- A multi-member group with tint → expected per-member tinted colors.
- An SVG with IDs/gradients → expected paint changes and preserved references.
- A pixel-art fixture → expected block output.

Some of these will **fail** on the current code. That is useful: they become the red tests that define the refactor.

### 4.7 Test data

Fixtures should include:

- 1×1, 2×2, 16×16, 256×256, 1024×1024, 2048×2048.
- Flat colors, hard edges, anti-aliased edges, gradients, noise, checkerboards.
- Fully transparent, semi-transparent, opaque.
- Palette with 2, 10, 50, 1000 colors.
- SVG with attributes, `style`, `<style>` CSS, gradients, `currentColor`, 3/4/6/8-digit hex, `rgb()`/`rgba()`/`hsl()`, named aliases, IDs referenced by `url(#...)`.
- Malformed/oversized files for error paths.

---

## 5. Refactor plan

### 5.1 Target domain model

Replace parallel maps with one model:

```ts
type Layer = {
  id: string;
  kind: 'extracted' | 'manual';
  members: ColorInstance[];
  sourceHex: string;
  targetHex?: string;
  tint?: TintSettings;
  enabled: boolean;
};

type Supergroup = {
  id: string;
  label: string;
  memberIds: string[];
  tint?: TintSettings;
};

type PaletteState = {
  layers: Layer[];
  supergroups: Supergroup[];
  groupingDistance: number;
  // image/processing fields stay separate
};
```

Derived values:

- `selectPalette(state)` → entries for raster worker.
- `selectRecolorPlan(state)` → one plan for raster, SVG, pixel art, and previews.
- `selectDisplayColor(layer)` → source/target/tint display color.
- `selectTintForLayer` / `selectTintForSupergroup` → precedence resolution.

### 5.2 Pure domain modules

Move to `utils/` (or a future `src/features/palette/`):

- `groupOperations.ts`: add/remove/move/merge/split/recompute/toggle.
- `paletteReducer.ts`: actions + reducer.
- `invariants.ts`: `assertPaletteInvariants(state)`.
- `recolorPlan.ts`: build source→target/tint entries.
- `tint.ts`: one tint implementation used everywhere.
- `colorDistance.ts`: one distance function (and optional ΔE2000 for tests).
- `svgColor.ts`: parse/recolor/sanitize.
- `processing/`: pure worker stages.

Each module gets unit tests and property tests.

### 5.3 Compose, don't duplicate

- One palette plan for `App`, worker, SVG, pixel art.
- One tint function for modal preview, worker, SVG.
- One color-distance function for extraction, regrouping, nearest match.
- One perceptual picker curve module shared by `ColorPickerModal` and `gradientCache`.
- One HSL conversion path; remove inline copies in `HighlightOverlay` and `TintModal`.
- One set of design tokens for `#33569a`, `#333`, type sizes, radii, shadows.

### 5.4 Remove manual-layer special cases

A manual layer is a `Layer` with `kind: 'manual'` and zero or more synthetic members. Merge/move/recompute should not branch on `manualLayerIds`.

### 5.5 Stable IDs and re-extraction policy

- Use deterministic IDs for extracted groups or persist a stable counter.
- Extract once per upload; store the raw frequency map/full color list.
- Regroup from the stored data when the threshold changes.
- Preserve user overrides by matching old/new representatives, or require explicit confirmation and reset dependent state atomically.
- Add invariant checks for overrides/supergroups after regrouping.

### 5.6 Split large components

- `App.tsx`: `useImageSource`, `usePalette`, `useProcessing`, `useModals`.
- `ControlPanel.tsx`: `ColorGroupCard`, `SupergroupCard`, `ColorMappingSection`, `PixelArtSection`, `CleanupSection`.
- `ImageWorkspace.tsx`: `Magnifier`, `HighlightOverlay`, `GridOverlay`, `ImageTabs`.
- Pass a store/context or a small command object instead of 50+ props.

### 5.7 Processing pipeline

- Extract `buildPaletteCache`, `solvePixels`, `bleedGuard`, `reconstruct`, `recolorPixelArt`, `compress` as pure/near-pure functions.
- Fix palette-to-group mapping: every palette entry with a group ID maps to that group.
- Fix member cache: in tint mode each member maps to its own index; do not overwrite with the last group entry.
- Initialize `tempIdxMap` from `lowResIdxMap`; never let buffer borders default to zero.
- Precompute group→palette index once.
- Replace per-pixel object allocation with packed integers/typed arrays.
- Use touched-key lists instead of `fill(0)` per pixel.
- Add job IDs, progress messages, cancellation, and stale-result rejection.
- Pre-downscale to ~2× target before processing.
- Add a 32³ nearest-color LUT.
- Implement pixel-art majority via histogram.
- Use WebP/quantized PNG for compression; never fall back to JPEG for transparent output.
- Define alpha/matte behavior explicitly.

### 5.8 SVG pipeline

- Parse with `DOMParser`.
- Traverse elements and paint properties; handle attributes, `style`, CSS classes, gradients, `stop-color`, `currentColor`.
- Build original-paint → target-paint mapping from the shared recolor plan.
- Replace only paint values; never touch IDs, selectors, geometry, or text.
- Support 3/4/6/8-digit hex, `rgb()`/`rgba()` (including space syntax), `hsl()`, and complete named-color aliases.
- Sanitize scripts, event handlers, `foreignObject`, and external references before download.
- Validate output by re-parsing and comparing geometry/IDs.

### 5.9 Consistency debt inventory

Known duplicates/dead code to resolve:

- `perceptualToHue`/`yToLightness` duplicated in `ColorPickerModal.tsx` and `gradientCache.ts`.
- Tint math duplicated in `colorUtils.ts`, `TintModal.tsx`, and `imageProcessor.worker.ts`.
- Inline HSL in `HighlightOverlay` and `TintModal`.
- Distance functions: `getColorDistance`, worker `getDistSq`, `findClosestColor` (unused).
- Palette construction repeated in `App.tsx`, worker Phase 1/3, pixel art.
- Group-key/palette-index mapping repeated in Phase 2/3.
- Thresholds: 1% in utils vs 0.25% + top 10 in App.
- Dead exports/components: `ColorItem`, `blendColors`, `sigmoidSnap`, `isAchromatic`, `getHueDistance`, `applyHueTint`, `saturationCache`, `imageDataToDataURL`, `ProcessingState`, `ColorHSL`.
- Dead props/state: `ControlPanel.selectedGroupIds`, `mobilePopup`, `tintOverrides`/`setTintOverrides` props.
- Naming inconsistency: `isHighlighActive`, `recolor` vs `tint`, `sourceHex` vs `representativeHex`, `percentage` meaning group-relative vs overall.
- CSS classes that do not exist in the current setup: `bg-dots`, `scrollbar-thin`, `custom-scrollbar`, `animate-in fade-in zoom-in`.

---

## 6. Phased execution

### Phase 0 — Baseline and gates (mostly done)

- [x] `npm install`
- [x] `npm run typecheck` passes
- [x] `npm run build` passes
- [x] Fix `return prev`
- [x] Add test tooling and config
- [x] Add ESLint/Prettier
- [x] Add CI workflow
- [x] Update audit-sensitive build dependencies

Exit: every PR runs typecheck + lint + unit + build.

### Phase 1 — Characterization tests

- [x] Add Vitest, fast-check, RTL, and Playwright.
- [x] Write tests for color math, extraction, palette indexing, pixel-art sampling, SVG recolor, group operations, and the color picker.
- [x] Add failing-then-fixed tests for SVG default recolor, SVG ID preservation, transparent extraction, tint shortest path/member preservation, and pixel-art majority.
- [x] Add a synthetic Phase 2 border test through the pure bleed-guard stage.
- [x] Add Playwright E2E coverage for upload → edit → apply → download (raster + SVG) and progress/cancel.

Exit: red tests exist for every P0 bug; green tests cover current good behavior.

### Phase 2 — Domain/state refactor

- [x] Introduce a `GroupState` state shape (`colorGroups`, manual layers, selections, enabled, overrides, tints, supergroups).
- [x] Extract pure group operations (`move`, `merge`, `recompute`, `remove`) and supergroup operations.
- [x] Add an invariant checker and property-based tests.
- [x] Remove manual-layer branching from group operations.
- [x] Make extracted group IDs stable; separate extraction from regrouping.
- [~] Derive palette/recolor plan from state (SVG plan done; raster still uses the palette directly).
- [x] Replace parallel group/palette `useState` fields with one `GroupState` history reducer.
- [x] Split group cards and supergroup cards out of `ControlPanel`.
- [x] Split the remaining `ControlPanel` sections and the grouping-distance `App` hook.

Exit: all group-operation tests and invariants pass; `App.tsx` no longer owns domain branching.

### Phase 3 — Color/tint consistency

- One tint implementation shared by UI, worker, SVG.
- Shortest-path hue interpolation.
- Separate tint from explicit target override.
- Per-group tint UI, or remove dead per-group code.
- One perceptual picker curve module.
- One color-distance module.

Exit: preview equals output; tint texture preserved; no override loss when removing tint.

### Phase 4 — Raster pipeline correctness and performance

- [x] Extract palette indexing, bleed guard, and majority downsample into testable modules.
- [x] Fix palette/group mapping, tint member cache, and border initialization.
- [x] Skip transparent pixels in extraction.
- [x] Fix pixel-art majority sampling.
- [x] Move raster extraction and transparency scanning off the main thread.
- [x] Precompute overlay group masks and remove per-frame magnifier readbacks.
- [x] Pre-downscale large sources to ~2x output; cap working dimensions.
- [x] Add a 32³ nearest-color LUT for palette fallback.
- [x] Touched-key generation stamps remove per-pixel `rw.fill(0)` / `rAdj.fill(0)` in Phase 3.
- [x] Add progress/cancel/job IDs, stale-result rejection, and tests.
- [x] Clamp pixel-art output to the target dimensions (clear error when the grid is too fine).
- [x] Never use lossy JPEG for transparent output; report compression target misses.

Exit: synthetic-image quality metrics pass; performance budgets pass; no 1px border corruption.

### Phase 5 — SVG pipeline

- [x] Replace regex with DOM traversal.
- [x] Shared recolor plan; disabled groups are absent from the plan and preserved.
- [x] Default group consolidation and `disableRecoloring`.
- [x] Alpha hex, modern `rgb()` space syntax, named aliases, gradients, inline styles, `<style>` blocks.
- [x] Sanitization of scripts/event handlers/external references.
- [x] Tests for geometry/ID/selector preservation and output re-parsing.
- [x] Add `currentColor`-specific and 4-digit-hex fixtures.

Exit: SVG fixtures preserve geometry/IDs/selectors and produce expected paint; default Apply works; disabled groups preserved.

### Phase 6 — UI consistency and accessibility

- [x] Fix source swatch display, tint display, dead controls/props, and per-group tint UI.
- [x] Fix color-picker hex editing and RGB/HSL synchronization.
- [x] Add labels to picker inputs.
- [x] Modal semantics, focus trap, Escape handling, and focus restoration.
- [x] Axe WCAG checks for the color picker and tint modal.
- [x] Shared design tokens (colors, compact type scale, spacing) and section controls.
- [x] Keyboard alternative for drag-and-drop (merge, supergroup, move-to-group menus).
- [x] Mobile “move to group”.
- [x] Increase small text sizes and add global `:focus-visible` styling.
- [x] Add error boundary and toasts.

Exit: axe checks pass; keyboard-only flow works; desktop actions have touch equivalents.

### Phase 7 — Product polish

- [x] Undo/redo (keyboard shortcuts + UI); reset remains.
- Progress/cancel UI.
- Before/after slider, zoom/pan.
- Supergroup rename/delete/single membership.
- Palette import/export/share.
- File drag-and-drop and paste.
- README, screenshots, license, metadata cleanup.

Exit: feature-complete for the next release with tests and docs.

---

## 7. Immediate next batch

Recommended first implementation batch (small, high signal):

1. Install test stack and add `vitest.config.ts`, `tests/setup.ts`.
2. Add unit tests for `colorUtils` conversions, hue distance, tint (including shortest path), and median filter.
3. Add raster extraction test with transparent pixels; make it fail, then fix extraction to skip alpha.
4. Add SVG fixture with IDs/CSS/gradients/default recolor; make tests fail, then implement a minimal DOM-based `recolorSvg` and shared recolor plan.
5. Extract `bleedGuard` from the worker and add the border-preservation test; fix `tempIdxMap` initialization.
6. Extract palette-cache construction and add the multi-member tint test; fix group/member index mapping.
7. Add reducer/invariant tests for merge/move/supergroup cleanup; then refactor `App.tsx` operations into the reducer.
8. Add CI workflow with typecheck, lint, unit, build.

This ordering gives us failing tests that describe the desired behavior before the refactor, so the refactor is measured rather than speculative.

---

## 8. Decisions needed

These are product/behavior decisions that tests should encode:

1. **Disabled group semantics:** preserve original colors, or absorb into nearest enabled group? (Current behavior is absorb; likely not what users expect.)
2. **Tint on achromatic colors:** leave unchanged, or allow adding saturation? (Current behavior only adjusts lightness.)
3. **NationStates compression:** if the target size cannot be met without visible quality loss, fail loudly, reduce dimensions, or allow a larger file?
4. **Pixel-art sampling:** true majority, center pixel, or average? (UI says majority; current code says nearest.)
5. **Re-extraction:** preserve manual edits by matching representatives, or reset with explicit confirmation?
6. **Supergroups:** single membership only, or allow a group in multiple supergroups? (Recommend single membership.)
7. **SVG paint scope:** attributes + inline style + `<style>` CSS + gradients, or a smaller supported subset documented in the README?

---

## 9. Risks

- Canvas/worker behavior differs across browsers; Playwright on Chromium is not enough for Safari/Firefox.
- `OffscreenCanvas` support and `convertToBlob` codec support vary.
- Golden-image tests can be brittle across platforms; prefer metrics and small synthetic fixtures over full-screenshot comparisons.
- Refactoring state and processing simultaneously makes regressions hard to attribute; keep them in separate phases.
- Dependency upgrades may change build behavior; do them in an isolated PR.
- “Quality” for edge smoothing is partly subjective; define metrics and fixture expectations explicitly.

---

## 10. Implementation log — location-aware recolouring

See [docs/location-aware-investigation.md](location-aware-investigation.md) for the full design and
measurements. Implemented in this pass:

- [x] Exact k-d-tree nearest-colour search (`utils/processing/colorKdTree.ts`) used by the 32³ LUT,
      the per-group member lookup, and region seeding. Compiled-Node LUT build at P=5 000 dropped
      from ~6.5 s to ~0.2 s; output is bit-for-bit identical to a full scan (test asserts this).
- [x] Bounded density scoring in `buildGroups` (64 anchors for large groups): 50 000 unique colours
      went from ~95 s to ~1.6 s.
- [x] Dense quantised colour→group lookup in `buildHighlightMasks`: 2048² went from ~416 ms to
      ~132 ms on the main thread.
- [x] `PixelRegion` / `RleSpan` model with deterministic ids, connected-component extraction in the
      analysis worker (`utils/processing/regions.ts`), and RLE rasterisation in the raster worker.
      Phase 1 now chooses a pixel's group from its region before falling back to colour.
- [x] Structure-aware adjustment: the analysis worker transfers a source-resolution region label
      map, so selection works on whole detected shapes instead of pixel circles. Tools are
      **Pick shape** (click a shape), **Brush** (a rough stroke snaps to every region it touches),
      plus **Detail** (paint raw pixels, including pixels in no region), **Unassigned** (a colour-
      tolerant wand over pixels outside every region), and **Eraser**. Rectangle and lasso were
      removed: once selection snaps to whole shapes they only re-selected the same regions.
      A region list, hover feedback, and a **Similar** action (every shape in the same colour
      groups) complete the help. Magnifier colour selection feeds the same workflow. The single
      numeric control is now labelled contextually (**Hit radius** for Brush/Pick, **Brush size**
      for Detail, **Colour match** for Unassigned) with an inline explanation of its effect.
- [x] Groups now own shapes: `ColorGroup.regionIds`, a group-card badge showing shape/pixel counts,
      and sampled source colours from the selection. **New group from selection** creates a real
      group with those colours and swatches instead of an empty manual placeholder; **Assign**
      merges the selection's colours into the target group and transfers shape ownership.
- [x] Tests: k-d-tree exactness and hint handling, LUT exactness plus a 1 000-colour budget,
      large-group nearest-member exactness, region determinism/spans/speck handling, and four E2E
      tests covering brush selection, whole-shape picking, unassigned-pixel selection, colour
      selection, and a real (non-empty) group created from a shape; plus a unit test for colour
      merging.

Still open: element-level regions for SVG (the SVG recolor plan remains paint/hex keyed), and
region-aware representatives in Phase 2/3 (currently still group averages). These do not block the
raster workflow.

---

## 11. Colour-and-feature breakdown (see feature-segmentation-investigation.md)

- [x] Measured why colour-only grouping fails on anime art (one 44k-pixel region at the default
      threshold), and rejected edge-based segmentation after prototyping it.
- [x] Added colour-tolerance feature extraction (`utils/processing/features.ts`), tolerance 20,
      minimum 60 px, with RLE spans, mean colour, position label and border flag.
- [x] Features are owned by colour groups by default (`featureIds`), shown as highlighted thumbnails
      inside each group card. Drag a part to another group or use its menu to move it / select it on
      the image; moving creates the matching region so the output changes too.
- [x] Grouping-slider rebuild preserves `featureIds`/`regionIds` and re-homes orphans to the nearest
      surviving colour group — shapes no longer disappear when the slider moves.
- [x] Adjust bar has a self-explaining **?** panel describing each tool, their interaction and the
      pick → target group → assign workflow.
- [x] Part chips highlight their pixels on hover, matching colour-group hover feedback.
- [x] Every colour group has at least one selectable part: unclaimed pixels become a remnant part,
      and the old ten-group cap was removed so small distinct colours stay recolourable.
- [x] E2E tests covering feature/group integration, the slider regression, the anime fixture, and a
      green part that highlights on hover and recolours to red.

Open: semantic names (needs a segmentation model), automatic merging of disconnected hair parts,
and a larger/filterable feature gallery.

---

## 12. Adaptive colour grouping distance

- [x] Replaced the fixed default of 45 with `chooseDistanceThreshold()` /
      `extractColorGroupsAuto()` ([colorUtils.ts](/root/irodori/utils/colorUtils.ts)), which scans
      candidate distances with a cheap grouping pass and prefers a threshold keeping 5–12
      significant groups with no group above ~55% of the image.
- [x] Analysis worker returns `suggestedThreshold`; the slider starts at the image-specific value.
- [x] Removed the last ten-group cap from the slider's regroup path
      ([useGroupingDistance.ts](/root/irodori/hooks/useGroupingDistance.ts)) — low thresholds can now
      show all significant colour groups instead of silently dropping the tail.
- [x] Added unit tests for flat, detailed and broad-spectrum images; see
      [auto-grouping-investigation.md](/root/irodori/docs/auto-grouping-investigation.md).

- [x] Remnant parts now cover **all** unclaimed pixels via nearest-colour-group assignment (100%
      coverage on the fixtures), minimum feature size lowered to 60 px, and the 10-group cap removed.
- [x] Palette mode defaults to an exact flat recolour (`preserveShading` off) and hard-snaps edge
      blends; tint mode keeps the residual blend. E2E asserts canonical pixels and crisp edges.

- [x] Auto-select the default recolour method from image texture: flat/vector images use palette
      mode, detailed artwork uses tint mode ([imageStyle.ts](/root/irodori/utils/imageStyle.ts)).
      SVG uploads keep palette mode. Unit tests cover flat, gradient and hard-edged colour cases.

- [x] Mobile layout: full-height Edit/Preview tabs (a split pane proved unreadable), collapsed part
      chips and fine-tuning sliders, Apply reachable in both tabs; tabs are CSS-only to avoid
      re-rendering the control tree (~700 ms → ~89 ms), with internal scrolling verified; see
      [mobile-layout-investigation.md](/root/irodori/docs/mobile-layout-investigation.md).

- [x] Oklab tinting preserves perceptual lightness (dark folds stay dark) and chroma magnitude
      (neutrals stay neutral with no special mode). Removed the `includeAchromatic` flag/checkbox and
      the obsolete Preserve Shading toggle. Fixed the `extractFeatures` working-label overflow on
      large images (both the working and returned maps are 32-bit).
      See [tint-color-science.md](/root/irodori/docs/tint-color-science.md).

- [x] Tint mode applies the pure Oklab tint directly to each source pixel, preserving antialiased
      edges instead of quantising them through the palette (0.119 → 0.302 intermediate-pixel ratio,
      source 0.288). See [edge-quality.md](/root/irodori/docs/edge-quality.md).

Open: expose the auto-selection score in the UI so users can see why a threshold/mode was chosen.

---

## 13. Hardening pass (review fixes)

- [x] All palette/group/region indices widened from 16-bit to 32-bit. A 34 000-group palette used
      to throw in `buildPaletteIndex`; the new boundary test covers it. Palette-entry indices,
      group keys, region labels and sampled LUT values are all 32-bit.
- [x] `analyzeImageStyle` uses a fixed ~50k sample budget. The old two-axis stride sampled only 625
      pixels on a 4 MP image, so a four-colour flag was classified as tint mode.
- [x] Region labels are stable (`PixelRegion.label`) instead of array ordinals. Editing/merging/
      deleting a shape no longer shifts every later selection. A regression E2E selects another
      shape after a shape edit.
- [x] Colour moves/merges/recomputes re-home regions instead of deleting them; shape-created groups
      are deletable real groups and no longer appear in `manualLayerIds`.
- [x] Partial brush/detail selections subtract their spans from existing regions. A one-pixel brush
      no longer deletes a whole background shape.
- [x] Debug exports omit the derived label map (4 MP: 5.8 s / 10 MB saved) and use compact JSON.
      Imports validate nested state, rebuild the map from regions, reject configs without a source,
      and clear transient selection/picker state.
- [x] Tint hot path shares one source conversion per pixel, caches hue directions, and caches
      transformed source colours per group. Tint E2E runtimes dropped by roughly a third on the
      device.
- [x] Analysis avoids the redundant manual-threshold grouping pass, uses a 32³ LUT for remnant
      assignment (4 MP: ~11 s → ~2 s), scales the minimum region size with image area, and caches
      HSL values for auto-threshold scanning (50k colours: ~7.4 s → ~2.8 s).
- [x] SVG upload resets the method to palette (tested after a tinted raster), analysis workers are
      recreated on upload, and selection tools/state reset per image.
- [x] Mobile tab radios are focusable (`sr-only` + focus-visible outline) rather than `display:none`.

---

## 14. Auto part detection (no manual painting)

The goal is that a user clicks a visible part and recolours it, without painting a mask. The
original feature grower could not do that:

- `extractFeatures` compared `perceptualDistSq(...)` (a **squared** distance) against `tolerance`
  (20), so the real budget was a distance of ~4.5. On the 227×284 anime fixture that produced
  **99 fragments**; hair highlights, folds and antialiasing each became separate parts.
- Features were only a sidebar model. The worker's label map came from `extractRegions`, which
  kept only exact palette-member colours, so "Pick shape" selected one shade of a part rather than
  the part the user saw.

Changes:

- `tolerance` is documented and implemented as a true perceptual distance.
  `suggestFeatureTolerance()` uses the existing sampled style: `uniqueRatio < 0.02` (flat art) gets
  16; detailed art gets `16 + (meanGradient - 2) × 0.3`, capped at 22. The anime fixture chooses 20,
  the wavy Union Jack 18, the ribbon 18, and the cross 16.
- The analysis worker turns detected parts into the **same** `PixelRegion`s the processing worker
  consumes (`buildFeatureRegions`). The UI and output now share one shape model, so a click maps to
  exactly the pixels the worker will recolour.
- `mergeFeatureFragments()` joins adjacent fragments of the same colour group when their shared
  boundary averages at most 24/765 per-pixel channel difference. Hair against a same-coloured
  background (average 74) and hair against skin stay separate; the wavy flag's red diagonal
  fragments (average 6–8) become one part. Remnant features are never folded into a real part, so a
  part never selects scattered leftovers.
- Cross-group boundary pixels are excluded from worker regions. Leaving antialiased blends inside a
  palette-mode region baked the blend into the target and raised the wavy-flag intermediate-pixel
  metric from ~1k to ~16k; eroding those pixels from the region restores the edge pipeline and the
  metric falls to ~4.7k.
- The initial selection tool is **Pick shape** and clicking a part is the primary path. Brush,
  detail, unassigned and the part picker moved behind **Correct**; hit radius is only shown with
  the tools that use it. The target-group dropdown shows the group's source hex and part count
  instead of an internal `group-…` id.

Measured on the committed fixtures (`extractFeatures` + merge; regions exclude boundary pixels):

| Fixture | Before (effective d≈4.5) | After |
|---|---:|---:|
| anime portrait | 99 features | 75 parts; hair 17 315 px, face 3 959 px, one click recolours only the hair |
| wavy Union Jack | 113 features, red diagonals fragmented | 60 parts, each red diagonal one part |
| green ribbon | 75 features | 49 parts |
| red cross | 28 features | 16 parts |
| flat flag | 4 features | 4 unchanged quadrants |

Tests: 191 unit/property/integration tests and 31 Playwright tests pass. The new E2E test
`one click on an auto-detected part recolours only that part` proves the hair can be split into a
new group and turned green while the face and same-coloured background keep their pixels. The
palette-edge guard still passes at 1X (exact target pixels >20k, intermediate <8k).
