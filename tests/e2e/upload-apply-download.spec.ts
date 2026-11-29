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
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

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
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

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
    // Shading preservation now lives in tint mode; its Oklab transform keeps
    // each fold's relative lightness while changing the hue.
    await page.getByTestId('recolor-mode-tint').click();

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
    const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
    await dialog.waitFor();
    await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
    await dialog.getByRole('button', { name: /Apply Tint/i }).click();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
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

  test('shape selection creates an editable region group', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'flag.png');
    await expect(page.getByTestId('selection-toolbar')).toBeVisible();

    const groupsBefore = await page.getByTestId('color-group').count();
    await page.getByTestId('selection-advanced-toggle').click();
    await page.getByTestId('selection-tool-brush').click();

    const canvas = page.getByTestId('image-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + box!.width * 0.3;
    const startY = box!.y + box!.height * 0.3;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 40, startY + 30, { steps: 6 });
    await page.mouse.up();

    const countLabel = page.getByTestId('selection-count');
    await expect(countLabel).toBeVisible();
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    expect(selected).toBeGreaterThan(0);

    await page.getByTestId('selection-new-group').click();
    await expect(page.getByTestId('color-group')).toHaveCount(groupsBefore + 1);
    await expect(page.getByTestId('selection-count')).toHaveCount(0);

    // The new group is a real group: it owns the shape and its sampled colours.
    const newGroup = page.getByTestId('color-group').last();
    await expect(newGroup.getByTestId('group-shapes')).toContainText('1 shape');
    expect(await newGroup.locator('.subcolor-item').count()).toBeGreaterThan(0);
    expect(await newGroup.getByTestId('source-color').textContent()).toMatch(/#[0-9a-f]{6}/i);

    // The new region group participates in recolouring like any other group.
    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  });

  test('pick tool selects a whole detected shape, not a pixel circle', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'flag.png');
    await page.getByTestId('selection-tool-select').click();

    const box = await page.getByTestId('image-canvas').boundingBox();
    expect(box).not.toBeNull();
    const x = box!.x + box!.width * 0.2;
    const y = box!.y + box!.height * 0.2;
    await page.mouse.move(x, y);
    await expect(page.getByTestId('hovered-region')).toBeVisible();
    await page.mouse.click(x, y);

    const countLabel = page.getByTestId('selection-count');
    await expect(countLabel).toContainText('1 part');
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    // A single quadrant of the fixture is 16x16 pixels of a 64x64 image.
    expect(selected).toBeGreaterThan(10_000);

    await page.getByTestId('selection-clear').click();
    await expect(countLabel).toHaveCount(0);
  });

  test('shape labels stay correct after a shape has been assigned', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'flag.png');
    await page.getByTestId('selection-tool-select').click();

    const box = await page.getByTestId('image-canvas').boundingBox();
    expect(box).not.toBeNull();
    const click = async (px: number, py: number) => {
      const x = box!.x + box!.width * px;
      const y = box!.y + box!.height * py;
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      return { x, y };
    };

    await click(0.2, 0.2);
    await page.getByTestId('selection-new-group').click();
    await expect(page.getByTestId('selection-count')).toHaveCount(0);

    // The array of regions was rebuilt by the edit. The old label map still
    // pointed at array positions, so this used to hover/select the new manual
    // region instead of the bottom-right quadrant.
    const { x, y } = await click(0.8, 0.8);
    await page.mouse.move(x, y);
    await expect(page.getByTestId('hovered-region')).toBeVisible();
    await expect(page.getByTestId('hovered-region')).not.toContainText('region-manual');
    await page.mouse.click(x, y);
    await expect(page.getByTestId('selection-count')).toContainText('1 part');
  });

  test('deleting a shape-created group removes it', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'flag.png');
    const before = await page.getByTestId('color-group').count();
    await page.getByTestId('selection-advanced-toggle').click();
    await page.getByTestId('selection-tool-brush').click();
    const box = await page.getByTestId('image-canvas').boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.4, box!.y + box!.height * 0.4, { steps: 4 });
    await page.mouse.up();
    await page.getByTestId('selection-new-group').click();
    await expect(page.getByTestId('color-group')).toHaveCount(before + 1);

    await page.getByTestId('color-group').last().getByTestId('delete-group').click();
    await expect(page.getByTestId('color-group')).toHaveCount(before);
  });

  test('SVG upload resets the method to palette after a tinted raster', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'union-jack-wave.png');
    await page.getByTestId('recolor-mode-tint').click();
    await expect(page.getByTestId('recolor-mode-tint')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('image-upload').setInputFiles(fixture('flag.svg'));
    await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('recolor-mode-palette')).toHaveAttribute('aria-pressed', 'true');
  });

  test('anime portrait: features live inside colour groups and can be recoloured', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'anime-portrait.png');

    // Features are assigned to colour groups by default, not shown separately.
    expect(await page.getByTestId('group-feature-chip').count()).toBeGreaterThan(5);
    const shapesBefore = (await page.getByTestId('group-shapes').allInnerTexts())
      .reduce((sum, text) => sum + (parseInt(text, 10) || 0), 0);
    expect(shapesBefore).toBeGreaterThan(0);

    // Moving the grouping slider rebuilds colour groups but must keep shapes.
    // Chips are capped per card, so compare the total shape count instead.
    await page.locator('[aria-label="Color Grouping"]').fill('80');
    const shapesAfter = (await page.getByTestId('group-shapes').allInnerTexts())
      .reduce((sum, text) => sum + (parseInt(text, 10) || 0), 0);
    expect(shapesAfter).toBe(shapesBefore);
    await expect(page.getByTestId('adjust-help-toggle')).toBeVisible();
    await page.getByTestId('adjust-help-toggle').click();
    await expect(page.getByTestId('adjust-help')).toContainText('How parts work');

    // Pick a detected part from inside its group.
    await page.getByTestId('group-feature-chip').first().click();
    await page.getByRole('button', { name: 'Select on image' }).click();
    const countLabel = page.getByTestId('selection-count');
    await expect(countLabel).toBeVisible();
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    expect(selected).toBeGreaterThan(200);

    await page.getByTestId('selection-similar').click();
    await expect(countLabel).toBeVisible();

    const groupsBefore = await page.getByTestId('color-group').count();
    await page.getByTestId('selection-new-group').click();
    await expect(page.getByTestId('color-group')).toHaveCount(groupsBefore + 1);
    await expect(page.getByTestId('color-group').last().getByTestId('group-shapes')).toBeVisible();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  });

  test('one click on an auto-detected part recolours only that part', async ({ page }) => {
    test.setTimeout(120_000);
    await upload(page, 'anime-portrait.png');
    // Exact palette targets make the assertion unambiguous.
    await page.getByTestId('recolor-mode-palette').click();

    const box = await page.getByTestId('image-canvas').boundingBox();
    expect(box).not.toBeNull();
    // No selection tool needs to be chosen: picking a part is the default.
    await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.16);

    const countLabel = page.getByTestId('selection-count');
    await expect(countLabel).toContainText('1 part');
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    expect(selected).toBeGreaterThan(8_000);

    const groupsBefore = await page.getByTestId('color-group').count();
    await page.getByTestId('selection-new-group').click();
    await expect(page.getByTestId('color-group')).toHaveCount(groupsBefore + 1);

    const newGroup = page.getByTestId('color-group').last();
    await newGroup.getByTestId('target-color').click();
    const input = page.getByLabel('Hex color');
    await input.fill('#00ff00');
    await input.press('Enter');
    await page.getByRole('button', { name: /apply color/i }).click();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

    const probes = await page.evaluate(() => {
      const processed = document.querySelector('img[alt="Cleaned"]') as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = processed.naturalWidth;
      canvas.height = processed.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(processed, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let green = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 60 && data[i + 1] > 200 && data[i + 2] < 60) green++;
      }
      const at = (fx: number, fy: number) => {
        const x = Math.floor(canvas.width * fx);
        const y = Math.floor(canvas.height * fy);
        const offset = (y * canvas.width + x) * 4;
        return [data[offset], data[offset + 1], data[offset + 2]];
      };
      return { green, face: at(0.5, 0.62), background: at(0.05, 0.05) };
    });

    expect(probes.green).toBeGreaterThan(5_000);
    const isGreen = ([r, g, b]: number[]) => g > 150 && g > r * 1.5 && g > b * 1.5;
    expect(isGreen(probes.face)).toBe(false);
    expect(isGreen(probes.background)).toBe(false);
  });

  test('green parts show on hover and are recolourable', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'green-ribbon.png');
    // Exact palette target keeps the recolouring assertion unambiguous.
    await page.getByTestId('recolor-mode-palette').click();

    const greenPart = page.locator('[data-testid="group-feature-chip"][data-mean-hex="#66ad8b"]').first();
    await expect(greenPart).toBeVisible();
    await greenPart.hover();
    await expect(page.getByTestId('selection-overlay')).toBeVisible();

    await greenPart.click();
    await page.getByRole('button', { name: 'Select on image' }).click();
    await page.getByTestId('selection-new-group').click();

    const newGroup = page.getByTestId('color-group').last();
    await newGroup.getByTestId('target-color').click();
    const input = page.getByLabel('Hex color');
    await input.fill('#ff0000');
    await input.press('Enter');
    await page.getByRole('button', { name: /apply color/i }).click();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

    const redPixels = await page.evaluate(() => {
      const processed = document.querySelector('img[alt="Cleaned"]') as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = processed.naturalWidth;
      canvas.height = processed.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(processed, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 180 && data[i + 1] < 80 && data[i + 2] < 80) count++;
      }
      return count;
    });
    // Selecting a part now recolours exactly that part; it no longer expands
    // to every pixel of any overlapping colour region.
    expect(redPixels).toBeGreaterThan(500);
  });

  test('unassigned pixels can be selected and recoloured', async ({ page }) => {
    test.setTimeout(90_000);
    // The anime artwork has plenty of antialiased pixels no feature claims.
    await upload(page, 'anime-portrait.png');
    await page.getByTestId('selection-advanced-toggle').click();
    await page.getByTestId('selection-tool-unassigned').click();

    const box = await page.getByTestId('image-canvas').boundingBox();
    expect(box).not.toBeNull();
    const countLabel = page.getByTestId('selection-count');
    // The exact leftover pixels depend on the auto-chosen grouping threshold,
    // so probe a few points in the textured area until the wand catches one.
    for (let py = 0.25; py <= 0.75 && await countLabel.count() === 0; py += 0.1) {
      for (let px = 0.15; px <= 0.85 && await countLabel.count() === 0; px += 0.1) {
        await page.mouse.click(box!.x + px * box!.width, box!.y + py * box!.height);
      }
    }
    await expect(countLabel).toBeVisible();
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    expect(selected).toBeGreaterThan(0);

    await page.getByTestId('selection-new-group').click();
    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  });

  test('magnifier colour selection feeds the same region workflow', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'flag.png');
    // The magnifier belongs to the inspect tool; picking parts is the default.
    await page.getByTestId('selection-tool-pan').click();

    const canvas = page.getByTestId('image-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    // Top-left quadrant of the fixture is a solid red field.
    const x = box!.x + box!.width * 0.2;
    const y = box!.y + box!.height * 0.2;
    await page.mouse.move(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);

    const selectColour = page.getByTestId('magnifier-select-color');
    await expect(selectColour).toBeVisible();
    await selectColour.click();

    const countLabel = page.getByTestId('selection-count');
    await expect(countLabel).toBeVisible();
    const selected = parseInt((await countLabel.innerText()).replace(/\D/g, ''), 10);
    expect(selected).toBeGreaterThan(100);
  });

  test('palette mode uses the exact target colour and keeps hard edges', async ({ page }) => {
    test.setTimeout(90_000);
    await upload(page, 'union-jack-wave.png');
    await page.getByRole('button', { name: '1X', exact: true }).click();
    await page.getByTestId('recolor-mode-palette').click();

    const cards = page.getByTestId('color-group');
    let redIndex = -1;
    for (let i = 0; i < await cards.count(); i++) {
      if ((await cards.nth(i).getByTestId('source-color').textContent()).toLowerCase().includes('a00f21')) redIndex = i;
    }
    expect(redIndex).toBeGreaterThanOrEqual(0);
    await cards.nth(redIndex).getByTestId('target-color').click();
    await page.getByLabel('Hex color').fill('#00ff00');
    await page.getByLabel('Hex color').press('Enter');
    await page.getByRole('button', { name: /apply color/i }).click();

    await page.getByTestId('apply-button').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

    const metrics = await page.evaluate(() => {
      const image = document.querySelector('img[alt="Cleaned"]') as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let exact = 0, intermediate = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r === 0 && g === 255 && b === 0) exact++;
        if (g > 60 && g < 200 && r > 30 && r < 200 && b > 30 && b < 200) intermediate++;
      }
      return { exact, intermediate };
    });
    expect(metrics.exact).toBeGreaterThan(20_000);
    expect(metrics.intermediate).toBeLessThan(8_000);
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
