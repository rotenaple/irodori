# Tint-mode edge quality

## Measured problem

Comparing the red-cross fixture before and after tinting all red groups green at 1X:

| | intermediate pixels at edges |
|---|---:|
| source | 0.288 |
| old palette reconstruction | 0.119 |
| direct tint | **0.302** |

("Intermediate" = pixel luminance at least 20% inside a 3×3 local min/max. More intermediate
pixels means smoother antialiasing.)

Zoomed crops made the difference visible: the old output had a blocky dark-green staircase where
the source had a smooth red→white ramp.

## Root cause

Phase 3 reconstructed every output pixel from a **palette of discrete group colours**. An
antialiased pixel whose source colour sat between red and white was quantised to one member colour,
then rebuilt by projecting onto the two group representatives. Two things crushed the ramp:

1. a steep sigmoid (`k` 8–28 with a 0.15 dead zone) mapped `t=0.3` to roughly `0.03`;
2. when no matching midpoint existed locally, tint mode snapped `t` to `0.12/0.88`.

Lowering the sigmoid slope and softening the snap helped only marginally (0.119 → 0.117): the
quantisation itself was the dominant loss.

## Fix

Tint mode now has a **direct fast path** in the worker: once Phase 1/2 have decided which group
owns a pixel, Phase 3 transforms the exact source pixel with `applyTintToRgb(source, baseHue, tint)`
instead of looking it up in the palette. Because the tint is a pure colour transform that preserves
Oklab lightness, every antialias step, fold and texture detail survives unchanged.

- Palette mode keeps the original reconstruction — flat targets want hard, crisp boundaries.
- Preserved pixels (thin outlines, disabled groups) still copy the native pixel directly.
- Alpha handling is unchanged.

### Residual colour fringe

The first direct-tint version left a faint red fringe (hundreds of reddish pixels) on the white
cross: antialias pixels of the old colour are faint enough to be assigned to the neutral group, so
they kept their original hue. The direct tint path now blends tints from **all nearby groups** by
spatial weight. An identity group is down-weighted only when a **neutral colour** is involved —
either the identity group itself is achromatic, or a neighbouring retinted group is (a retinted
white group has no meaningful source hue). A tinted group that only grazes the outer 5×5 window is
too far to trigger this. Reddish fringe pixels on the red-cross fixture: **481 → ~50** (asserted
< 100).

### Chromatic-to-chromatic boundaries

A reported anime illustration showed a dark blue iris turning brown when only its pale blue
highlight was retinted. Two independent causes were found:

1. **Identity tints were not no-ops.** `applyTintToRgb` rotated every chromatic pixel to the
   group's average hue. At tight grouping the iris landed in a mostly-neutral *dark* group whose
   average hue was a meaningless 303°, so "untinted" turned `[15,58,78]` (blue) into `[79,41,36]`
   (brown). Identity tints now return the exact source pixel.
2. **Identity groups were down-weighted at every boundary.** The dark iris group was classified
   neutral, so the pale highlight's retint also won the iris pixels. `utils/processing/tintBlend.ts`
   now suppresses only **light neutral** identity groups (white/grey surfaces collect old-colour
   fringes) or groups next to a retinted achromatic colour. Dark neutral-looking groups keep their
   pixels, and a tinted group that only grazes the 5×5 window cannot flip an interior.

Retinting the pale highlight to either green or pink now leaves the iris blue. The regression is
covered by `tests/e2e/chromatic-boundary.spec.ts` and the `identityCanBleed` unit tests.

## Complex graphics: jagged boundaries

A detailed anime illustration (reported via a debug snapshot) showed ragged, expanding edges where
the tinted light-blue highlights met the dark-blue iris. The group solve itself was fine; the jank
came from the **integer distance tiers** used to accumulate neighbouring groups' influence
(1.0 at the centre, 0.5 for side neighbours, 0.2 for the outer ring). At a 1.4×/2× upscale those
tiers change in steps as the output pixel crosses the source grid, so the blend boundary followed a
staircase.

The influence now uses a Gaussian of the **fractional** source-pixel distance
(`utils/processing/spatialWeights.ts`), making it continuous across source-pixel boundaries while
still fading distant groups to near zero so interiors do not take a neighbour's tint. The zoomed
iris boundary goes from a notched, irregular edge to a clean ramp; all existing edge regressions
(Union Jack, red-cross fringe, neutral areas, thin outlines) still pass.

## Tests

- `tests/e2e/mobile-layout.spec.ts` → "tint mode preserves antialiased edges" downloads a 1X tinted
  output and asserts its intermediate-pixel ratio is at least 90% of the source's.
- `tests/e2e/mobile-layout.spec.ts` → "tinting white does not recolour red or blue areas" checks
  deep interiors keep their hue and the boundary pixel takes the new colour.
- `tests/unit/processing/spatialWeights.test.ts` locks in continuity and falloff of the blend
  kernel so a future switch back to discrete tiers is caught.
