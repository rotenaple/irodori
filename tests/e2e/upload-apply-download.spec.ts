import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';

const fixture = (name: string) =>
  path.resolve(process.cwd(), 'tests/e2e/fixtures', name);

async function upload(page: Page, name: string) {
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(fixture(name));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
}

async function setFirstGroupTarget(page: Page, hex: string) {
  const group = page.getByTestId('color-group').first();
  await group.getByTestId('target-color').click();
  const input = page.getByLabel('Hex color');
  await input.fill(hex);
  await input.press('Enter');
  await page.getByRole('button', { name: /apply color/i }).click();
}

test.describe('Irodori end-to-end', () => {
  test('raster: upload, edit palette, apply, download PNG', async ({ page }, testInfo) => {
    await upload(page, 'flag.png');
    await setFirstGroupTarget(page, '#00ff00');

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 30_000 });

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-button').click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/-irodori\.png$/);
    const outputPath = testInfo.outputPath('flag-irodori.png');
    await download.saveAs(outputPath);
    const png = PNG.sync.read(await readFile(outputPath));

    expect(png.width).toBeGreaterThan(0);
    expect(png.height).toBeGreaterThan(0);

    let greenPixels = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
      if (r < 40 && g > 200 && b < 40) greenPixels++;
    }
    expect(greenPixels).toBeGreaterThan(0);
  });

  test('SVG: upload, edit palette, apply, preserve ids and download', async ({ page }, testInfo) => {
    await upload(page, 'flag.svg');
    await setFirstGroupTarget(page, '#ff00ff');

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 30_000 });

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-button').click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/-irodori\.svg$/);
    const outputPath = testInfo.outputPath('flag-irodori.svg');
    await download.saveAs(outputPath);
    const svg = await readFile(outputPath, 'utf8');

    expect(svg).toContain('<svg');
    expect(svg).toContain('id="a1b2c3"');
    expect(svg).toContain('url(#a1b2c3)');
    expect(svg).toContain('#ff00ff');
  });

  test('wavy Union Jack keeps shading when a group is recoloured at high grouping', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await upload(page, 'union-jack-wave.png');
    await expect(page.getByTestId('preserve-shading')).toHaveAttribute('aria-checked', 'true');

    await page.locator('[aria-label="Color Grouping"]').fill('85');
    // Keep PNG output so JPEG artefacts cannot fake shading variation.
    await page.getByRole('button', { name: '1X', exact: true }).click();

    // Find the reddest group and recolour it green.
    const cards = page.getByTestId('color-group');
    const cardCount = await cards.count();
    let redIndex = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < cardCount; i++) {
      const label = await cards.nth(i).locator('[data-testid="source-color"]').innerText();
      const match = label.match(/#[0-9a-fA-F]{6}/);
      if (!match) continue;
      const hex = match[0].slice(1);
      const score = parseInt(hex.slice(0, 2), 16) - parseInt(hex.slice(2, 4), 16);
      if (score > bestScore) { bestScore = score; redIndex = i; }
    }
    expect(redIndex).toBeGreaterThanOrEqual(0);
    await cards.nth(redIndex).locator('[data-testid="target-color"]').click();
    const hexInput = page.getByLabel('Hex color');
    await hexInput.fill('#00ff00');
    await hexInput.press('Enter');
    await page.getByRole('button', { name: /apply color/i }).click();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 30_000 });
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-button').click();
    const download = await downloadPromise;
    const outputPath = testInfo.outputPath('union-jack-recoloured.png');
    await download.saveAs(outputPath);

    const bytes = await readFile(outputPath);
    const png = PNG.sync.read(bytes);

    let blue = 0;
    let green = 0;
    let total = 0;
    const greenLevels = new Set<number>();
    for (let y = 0; y < png.height; y++) {
      const fy = y / png.height;
      const inHorizontal = fy >= 0.44 && fy <= 0.56;
      for (let x = 0; x < png.width; x++) {
        const fx = x / png.width;
        if (!inHorizontal && !(fx >= 0.44 && fx <= 0.56)) continue;
        const i = (y * png.width + x) * 4;
        const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
        total++;
        if (b > r * 1.2 && b > g * 1.2) blue++;
        if (g > r * 1.2 && g > b * 1.2) {
          green++;
          greenLevels.add(Math.round(g / 8));
        }
      }
    }

    expect(total).toBeGreaterThan(0);
    // No blue patches should have been painted into the red cross.
    expect(blue / total).toBeLessThan(0.01);
    // The cross should actually be recoloured...
    expect(green / total).toBeGreaterThan(0.5);
    // ...and still contain its wave folds rather than one flat green.
    expect(greenLevels.size).toBeGreaterThan(3);

    // Areas that were not recoloured should be reproduced faithfully.
    const original = PNG.sync.read(
      await readFile(path.resolve(process.cwd(), 'tests/e2e/fixtures/union-jack-wave.png'))
    );
    expect(original.width).toBe(png.width);
    expect(original.height).toBe(png.height);

    let whiteDiff = 0;
    let whiteCount = 0;
    for (let i = 0; i < original.data.length; i += 4) {
      const [r, g, b] = [original.data[i], original.data[i + 1], original.data[i + 2]];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (min < 200 || max - min > 20) continue;
      whiteDiff += Math.abs(r - png.data[i]) + Math.abs(g - png.data[i + 1]) + Math.abs(b - png.data[i + 2]);
      whiteCount++;
    }
    expect(whiteCount).toBeGreaterThan(100);
    expect(whiteDiff / (whiteCount * 3)).toBeLessThan(6);
  });

  test('recolour methods are mutually exclusive', async ({ page }) => {
    await upload(page, 'flag.png');
    const paletteMode = page.getByTestId('recolor-mode-palette');
    const tintMode = page.getByTestId('recolor-mode-tint');
    const targetButton = page.getByTestId('color-group').first().getByTestId('target-color');

    await expect(paletteMode).toHaveAttribute('aria-pressed', 'true');
    await expect(targetButton).toBeEnabled();

    await tintMode.click();
    await expect(tintMode).toHaveAttribute('aria-pressed', 'true');
    await expect(paletteMode).toHaveAttribute('aria-pressed', 'false');

    // The single editor button now opens the tint dialog in tint mode.
    await targetButton.click();
    await expect(page.getByRole('dialog', { name: 'Tint Settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Close tint settings' }).click();

    await paletteMode.click();
    await targetButton.click();
    await expect(page.getByRole('dialog', { name: 'Target' })).toBeVisible();
  });

  test('undo and redo restore palette edits', async ({ page }) => {
    await upload(page, 'flag.png');
    const target = page.getByTestId('color-group').first().getByTestId('target-color');

    await setFirstGroupTarget(page, '#00ff00');
    await expect(target).toHaveAttribute('style', /background-color/);

    await page.getByTestId('undo-button').click();
    await expect(target).not.toHaveAttribute('style', /background-color/);
    await expect(page.getByTestId('redo-button')).toBeEnabled();

    await page.getByTestId('redo-button').click();
    await expect(target).toHaveAttribute('style', /background-color/);
  });

  test('cancel: progress is shown and cancel restarts the worker', async ({ page }) => {
    await page.addInitScript({
      content: `
        (() => {
          const RealWorker = window.Worker;
          window.__testWorkerTerminations = 0;
          window.__testWorkerCount = 0;
          class TestWorker {
            constructor(url, options) {
              // Let the image-analysis worker run for real; only mock the
              // processing worker whose result we are cancelling.
              if (String(url).includes('imageAnalysis')) {
                return new RealWorker(url, options);
              }
              window.__testWorkerCount++;
              this.onmessage = null;
              this.onerror = null;
            }
            postMessage(message) {
              setTimeout(() => {
                if (this.onmessage) {
                  this.onmessage({ data: { type: 'progress', jobId: message.jobId, progress: 0.42 } });
                }
              }, 0);
            }
            terminate() {
              window.__testWorkerTerminations++;
            }
          }
          window.Worker = TestWorker;
        })();
      `,
    });

    await upload(page, 'flag.png');
    await page.getByTestId('apply-button').click();

    const progress = page.getByTestId('processing-progress');
    await expect(progress).toBeVisible();
    await expect(progress).toHaveAttribute('aria-valuenow', '42');
    await expect(page.getByTestId('cancel-processing')).toBeVisible();

    await page.getByTestId('cancel-processing').click();
    await expect(page.getByTestId('apply-button')).toBeVisible();
    await expect(progress).toBeHidden();

    const state = await page.evaluate(() => ({
      terminations: (window as unknown as { __testWorkerTerminations: number }).__testWorkerTerminations,
      count: (window as unknown as { __testWorkerCount: number }).__testWorkerCount,
    }));
    expect(state.terminations).toBeGreaterThanOrEqual(1);
    expect(state.count).toBeGreaterThanOrEqual(2);
  });
});
