# Investigation: choosing the colour grouping distance automatically

The fixed default of **45** was too broad for detailed artwork. Measured with the real
`extractColorGroups` on the committed fixtures:

| Image | Threshold 45 | Largest group share at 45 | Better threshold |
|---|---:|---:|---:|
| flag.png | 4 groups | 25% | 45 (flat image, threshold hardly matters) |
| union-jack-wave.png | 3 groups | 44% | 30 → 5 groups, 41% |
| anime-portrait.png | 4 groups | **79%** | 20 → 8 groups, 50% |
| green-ribbon.png | 4 groups | 43% | 35 → 7 groups, 32% |

A single preset cannot serve both flat flags and detailed illustrations.

## Method

`chooseDistanceThreshold()` in [colorUtils.ts](/root/irodori/utils/colorUtils.ts) scans candidate
distances `[10, 15, 20, 25, 30, 35, 45, 60]` using a **cheap grouping pass** — it reuses the existing
HSL distance but skips the O(members²) representative scoring, which is the expensive part. For each
candidate it measures:

- number of **significant** groups (above the same 1% cutoff the UI uses — counting all clusters
  was the bug in the first prototype, since antialiasing specks inflated the count);
- share of the largest group.

It prefers the broadest threshold that keeps 5–12 significant groups and no group above ~55% of the
image, with penalties outside those bounds. The worker returns `suggestedThreshold`, and the app
initialises the slider from it. Flat images (≤32 exact colours) keep 45 by design.

Measured chosen values with the final scorer: flag 45, Union Jack 30, anime 20, green 35.

## Tests

[auto-threshold.test.ts](/root/irodori/tests/unit/color/auto-threshold.test.ts) pins three cases:
flat images keep a high threshold, detailed grey bands force a lower one, and a broad colour wheel
keeps the largest group below 60%. The E2E suite still passes unchanged with the adaptive defaults.

## Default recolour method

[imageStyle.ts](/root/irodori/utils/imageStyle.ts) samples the image for three cheap statistics:

| Image | unique colour ratio | gradient / edge density | groups | chosen mode |
|---|---:|---:|---:|---|
| flag.png | 0.0001 | 2 / 0.008 | 4 | palette |
| union-jack-wave.png | 0.026 | 8.7 / 0.052 | 5 | tint |
| anime-portrait.png | 0.158 | 14.9 / 0.176 | 8 | tint |
| green-ribbon.png | 0.092 | 9.2 / 0.088 | 7 | tint |

Palette mode is chosen only for flat, vector-like images (very few distinct colours *and* very few
edges), where a target hex should be applied absolutely. Anything with per-group variation uses
tint mode, which preserves the internal shading. The analysis worker returns `suggestedMode` and the
app sets the method on upload. SVG uploads keep palette mode because they are vector paint.

Three unit tests in [image-style.test.ts](/root/irodori/tests/unit/image-style.test.ts) cover flat,
smooth-gradient, hard-edged-but-colourful and 2000×2000 flat images. The last case guards the
fixed ~50k sample budget: the original two-axis stride sampled only 625 pixels at 4 MP and chose
tint mode for a four-colour flag. E2E tests that need an exact target now select
palette mode explicitly; the app's default follows the image.
