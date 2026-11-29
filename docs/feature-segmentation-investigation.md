# Investigation: colour-and-feature breakdown for complex illustrations

The goal is that a user can look at the left bar of an anime-style image, click something they
recognise as "the hair", and recolour it — without painting masks by hand.

Fixture used: the supplied 227×284 anime portrait, committed as
[tests/e2e/fixtures/anime-portrait.png](/root/irodori/tests/e2e/fixtures/anime-portrait.png).

## 1. What the current model does to this image

Measured with the real `extractColorGroups` / `extractRegions` functions:

| Grouping threshold | Colour groups | Regions | Largest region | Comment |
|---:|---:|---:|---:|---|
| 15 | 9 | 115 | 22 277 px | Hair fragments into many shades |
| 45 (default) | 4 | 76 | 44 198 px | Hair, skin and clothes merged into one grey group |
| 85 | 2 | 12 | 63 246 px | Almost the entire image is one region |

Colour alone cannot separate features here: hair, clothing shadows and background are all
desaturated greys. At the default threshold the character is one 44k-pixel blob, so "recolour the
hair" is impossible through the colour groups.

## 2. Techniques evaluated

### Edge/boundary segmentation — rejected

Prototype: Sobel-style gradient (max channel delta to right/down neighbour), flood fill through
low-gradient pixels, thresholds 24/40/60.

| Edge threshold | Segments ≥30 px | Largest segment |
|---:|---:|---:|
| 24 | 28 | 22 356 px |
| 40 | 22 | 32 615 px |
| 60 | 27 | 40 444 px |

Anime line art is anti-aliased and soft, so outlines are not a reliable barrier. The hair, face and
shirt still merge into one segment.

### Exact-colour connected components — the current implementation

76 regions at the default threshold, 55 of them under 100 px. Too fragmented to use as a feature
list; the big greys merge unrelated parts.

### Colour-tolerance region growing — chosen

A seed grows through neighbours whose colour stays within a perceptual tolerance of the seed.
Highlights and shadows of one part belong to the same feature.

| Tolerance | Segments ≥200 px | Result |
|---:|---:|---|
| 8 | 43 | Face and hair strands separate, but many slivers |
| 20 | 38 | Face, left/right hair, shirt panels, background are distinct |
| 80 | 38 | Starts over-merging hair with shirt |

Tolerance **20** with a **60 px** minimum (the original prototype used 200 px) was selected. On the
fixture it produces features including a 3 794 px face, several ~1–3k px hair components, shirt
panels and background pieces.

## 3. What is implemented

- [utils/processing/features.ts](/root/irodori/utils/processing/features.ts) — `extractFeatures()`
  produces deterministic features with RLE spans, bbox, centroid, mean colour, a coarse position
  label and a `touchesBorder` flag. Pixels in components below the minimum stay unlabelled so the
  **Detail** and **Unassigned** tools can still reach them.
- The analysis worker computes features alongside colour groups and regions and returns them.
- The separate feature list was removed. Features now live **inside** colour groups by default
  (`ColorGroup.featureIds`), assigned by nearest mean colour during analysis. A group card shows its
  parts as small **thumbnails with the part highlighted** — one hierarchy: group → parts → colours.
- A part chip can be dragged onto another group, or opened to choose **Move to group / New group /
  Select on image**. Moving a part creates a region for its pixels in the worker, so the move
  changes the output, not just the sidebar.
- **Select similar parts** in the Parts bar selects other non-background features with a close
  mean colour (how the several grey hair components can be recoloured together). Assign / New group
  then apply, with overlapping regions removed so the worker's first-wins rasterisation does not
  keep their old colours.
- Moving the **Color Grouping** slider used to rebuild colour groups from scratch and drop all
  spatial memberships. It now carries `featureIds` / `regionIds` over by group id and re-homes
  orphans to the nearest surviving group. An E2E assertion checks the part chips survive the slider.
- The Parts bar has a **?** help panel explaining the click-a-part workflow, the target group, and
  when to use the manual correction tools behind **Correct**.
- Hovering a part chip highlights exactly that part on the image, like hovering a colour group.
- Playwright uploads the anime portrait, checks the slider regression, picks a part from inside its
  group, uses Select similar, creates a group and applies successfully. A second test clicks the
  hair directly, creates a group and proves the face and same-coloured background are untouched.

## 3.1 Auto parts are now the worker regions

The original feature model was sidebar-only: the worker still used exact palette-member components,
so clicking a visible part selected one shade of it. It also compared a squared distance against an
unsquared tolerance, making the effective budget ~4.5 and fragmenting shaded parts.

Both are fixed. `extractFeatures` now takes a true perceptual distance; `suggestFeatureTolerance`
picks 16 for flat art and 16–22 for detailed art from the sampled image style. Detected parts are
converted to the worker's `PixelRegion`s by `buildFeatureRegions`, adjacent same-group fragments
with soft boundaries are merged by `mergeFeatureFragments`, and cross-group antialiased boundary
pixels stay out of the regions so palette mode keeps hard edges. Clicking a part is the default
interaction; the manual brush tools live behind **Correct**. Measurements and the exact thresholds
are in [quality-plan.md §14](quality-plan.md#14-auto-part-detection-no-manual-painting).

## 4. Limitations / next steps

- Feature names are positional + colour (`upper · #b9b8b6`), not semantic. Real labels like "hair"
  need a segmentation model; the thumbnails are the current way to identify a part visually.
- Hair is now one 17 315 px part on the anime fixture, and the wavy flag's red diagonals consolidate
  into single parts after the tolerance fix and soft-fragment merge. Remaining fragmentation is
  mostly small details; "Select similar parts" covers the rest. A proximity hierarchy could still
  help illustrations where one object is split by strong internal outlines.
- Hovering a part chip highlights that part over the source image, matching the existing colour
  group hover behaviour.
- Pixels no feature claimed are attached to their **nearest colour group** by a remnant pass, so
  every pixel is selectable and recolourable. Measured coverage rose from 66%–99% to **100%** on the
  anime and green fixtures. Minimum feature size was lowered from 200 px to 60 px so more small
  parts get their own thumbnail. The colour-group cap of 10 was also removed.
- Palette mode is now a true flat recolour: `preserveShading` defaults off, so the target hex is
  exact, and Phase 3 hard-snaps palette-mode edge blends instead of leaving a residual mix. On the
  wavy flag, exact target pixels rose from 1 204 to 32 613 and blended edge pixels fell from 13 107
  to 4 701 after cross-group boundary erosion. Tint mode keeps the soft blend to avoid jagged edges.
- Thumbnails are generated from the source image in the browser; for very large images a cached
  downscaled preview would be cheaper. A search/filter over many part chips would also help.
