# Tinting: luminance preservation and neutral handling

## Oklab tinting

The old tint math worked in HSL, where "lightness 50%" is a completely different perceived
brightness for blue and yellow. Tinting a shading ramp therefore collapsed its folds, and dark
outline pixels could become bright.

`applyTintToRgb` in [colorUtils.ts](/root/irodori/utils/colorUtils.ts) now works in **Oklab**:

1. Convert the source pixel to Oklab (`L` = perceptual lightness, `a/b` = chroma/hue).
2. Keep `L` unchanged (plus an optional small user offset).
3. Replace the chromatic component with one at the target hue, using the source's chroma so muted
   members stay muted. Out-of-gamut results are pulled back by reducing chroma, not lightness.
4. Per-member hue offsets from the group representative are preserved, so a blue fold in a red
   group stays relatively blue after the group is tinted.

Consequence: tinting red → green keeps every fold at its original brightness. A unit test checks
that a four-step shading ramp stays strictly ordered and each step's relative luminance stays
within 0.035.

## Neutrals need no separate user-facing mode

The earlier implementation had an early return for neutral pixels plus a `DEFAULT_CHROMA` fallback
for near-neutrals. The fallback was what turned a white cross green: a pixel with almost no chroma
was given a full dose of the target hue.

With Oklab the rule is: rotate the source chroma to the target hue, keeping both lightness and
chroma magnitude. A neutral pixel in a **chromatic** group has near-zero chroma, so it stays
neutral automatically — no user toggle. A neutral pixel in an **achromatic** group gets a small
default chroma, because otherwise “tint white” would have nothing to rotate. That decision is made
from the group representative, not a checkbox.

The `includeAchromatic` flag and its "Tint greys & white" checkbox were removed. Whether a neutral
area gets tinted is now decided **automatically from the group**:

- `buildEffectiveTints` attaches each group's `representativeHex` and a pixel-weighted
  `groupHasHue` to its tint.
- If a *neutral* pixel belongs to a group whose representative is also achromatic (a grey/white
  group), tinting gives it chroma proportional to the saturation slider — so grey hair or a white
  shirt can be colourised.
- If a neutral pixel is inside a *chromatic* group (e.g. a white fold in a red group), it has no
  chroma to rotate and stays white — so a white cross stays white when the red banner is tinted.
- An identity tint (saturation 0) injects nothing, so untinted groups are unchanged.

Unit tests cover all three cases. An E2E test asserts the checkbox is gone and that the red-cross
white cross stays white while the banner greens.

## Hot-path execution

The raster worker prepares each source pixel's Oklab/HSL values once, reuses them for every nearby
group's tint, caches Oklab hue directions, and caches transformed 24-bit colours per tinted group.
The UI preview still calls the simple `applyTintToRgb`, which shares the same core transform.
`tests/unit/color/conversions.test.ts` asserts the prepared and direct paths produce identical
pixels.

## Obsolete "Preserve shading" control removed

Shading preservation is now an inherent property of tint mode, not a separate toggle. The
`preserveShading` state, props and UI switch were removed throughout; palette mode is always a flat
absolute recolour. The Union Jack shading E2E now uses tint mode.

## Large-image analysis fix

`extractFeatures` used a `Uint16Array` working label map. On a 2000×920 image the seed counter
exceeded 65535, wrapped to zero, and made the flood fill loop forever — the analysis worker died
and no groups appeared. The working map is now `Uint32Array`, the returned map is optional and
32-bit, and feature extraction on that image now finishes in ~2 s. Region labels are 32-bit too.
