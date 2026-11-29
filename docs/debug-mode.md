# Debug mode: reproducible issue snapshots

Debug mode makes colour-recolouring bugs reproducible without a long exchange
of screenshots and settings. It captures the **exact configuration that
produces an output**, including the source image, so a maintainer can replay
the session and compare pixels.

## Enabling

- Click **Debug** in the header, or
- open the app with `?debug=1` (useful when asking a reporter to enable it).

A floating panel shows the current image, method, grouping distance and group
counts, with **Export config** and **Load config** actions. The panel sits below
modals and toasts, so it never blocks normal editing.

## Export

**Export config** downloads `<source>-irodori-debug.json`. It is a single,
self-contained file (`schema: "irodori-debug"`, `version: 1`) with:

| Section | Contents |
| --- | --- |
| `source` | Original file name, raster/SVG flag, dimensions, byte size, optional SHA-256, the source image as a data URL, and raw SVG markup when applicable |
| `parameters` | The **exact** object posted to the processing worker: upscale, cleanup sliders, palette, groups, disabled groups, regions, method (`recolorMode`), effective tints, and source dimensions |
| `session` | Grouping distance, all detected colours and features, the editable group state (groups, regions, selections, overrides, supergroups, enabled groups). Region labels are stored on the regions; the pixel label map is rebuilt on import instead of exported. |

`parameters` is not reconstructed for the export: "Apply" and "Export config"
read the same memoised object, so the snapshot cannot drift from what produced
the reported output. The image data URL is embedded, so no separate attachment
is required (the SHA-256 lets a maintainer verify the image independently).

## Replay

**Load config** parses and validates the snapshot, then restores every setting
and the whole group state. Auto-analysis is deliberately skipped on the
replayed image so fresh grouping cannot overwrite the reported groups. The
region label map is regenerated from the restored regions, and transient UI
state (selection, hovers, open pickers) is cleared. Press **Apply** to
reproduce the output. The E2E test `tests/e2e/debug-config.spec.ts` asserts
the replayed result is pixel-identical to the original.

Unsupported or corrupt files are rejected with a specific error message in the
panel. Validation covers the source image, parameters, grouping distance,
analysis arrays, image dimensions and group state before anything is applied.
