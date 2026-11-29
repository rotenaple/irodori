# Irodori

Irodori is a browser-based flag and image recoloring tool. It extracts the dominant colors in an uploaded image (including SVGs), lets you regroup or override them, and applies cleanup/upscaling so you can download a polished PNG or SVG for use in games like NationStates or anywhere else you need a tidy palette.

## Quick start

Requires Node.js 22+.

```bash
npm install
npm run dev
```

Then open the printed local URL (typically http://localhost:5173) in your browser.

For a production build:

```bash
npm run build
```

## Development checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm test            # Vitest
npm run test:e2e    # Playwright; run `npx playwright install chromium` once
npm run check       # typecheck + lint + tests + production build
```

The quality plan and test strategy live in [docs/quality-plan.md](docs/quality-plan.md).

## How to use

1. **Upload an image**: PNG/JPG or SVG. The app auto-detects colors and groups the most significant ones.
2. **Adjust the palette**:
   - Click a detected part on the image (hair, face, shirt, …), then press **New group** to recolour only that part or **Assign** to merge it into an existing group. **Similar** adds every part that shares its colour.
   - Toggle groups on/off, merge or split colors, or add manual layers.
   - Click a swatch to pick a new source color; click the target swatch to recolor it.
   - Drag colors between groups to reorganize them.
   - Auto-detection covers whole parts, so manual painting is normally unnecessary. If it misses one, open **Correct** for brush, pixel and eraser tools.
3. **Tweak quality**: Optional controls for denoising, edge protection, smoothing, and scaling (NationStates-friendly sizes for raster images). SVGs keep their vector resolution and skip post-processing.
4. **Process & export**: Press **Apply** to recolor. When finished, download a PNG (raster) or SVG (vector) version with the updated palette.

## Reporting an issue

Turn on **Debug** in the header (or open the app with `?debug=1`), reproduce the
problem, then press **Export config**. The downloaded `.json` contains the exact
worker parameters, the full group/region state, and the source image itself.
Attach it to the issue report — a maintainer can press **Load config** to replay
the exact session and get a pixel-identical output. See
[docs/debug-mode.md](docs/debug-mode.md) for details.

## Notes

- Recoloring can be disabled if you only want cleanup/upscaling on raster images.
- SVG uploads bypass filters and scaling to preserve vector fidelity.
- The default presets limit the palette to the most significant colors so results stay clean; you can recompute groups after changing anchor colors.
