import { expect, test } from '@playwright/test';
import path from 'node:path';

test.use({ viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true });

const fixture = path.resolve(process.cwd(), 'tests/e2e/fixtures/anime-portrait.png');

test('mobile uses full-height tabs without re-rendering the whole tree', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(fixture);
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });

  await expect(page.getByTestId('mobile-tab-edit')).toBeChecked();
  await expect(page.getByTestId('apply-button')).toBeVisible();
  const editHeight = await page.locator('aside').evaluate((element) => element.getBoundingClientRect().height);
  expect(editHeight).toBeGreaterThan(600);

  // The control pane must scroll internally; content must not overflow the
  // viewport, and Apply must be reachable by scrolling to the bottom.
  const scroller = page.locator('aside > div').first();
  const scrollMetrics = await scroller.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);
  await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const applyBox = await page.getByTestId('apply-button').boundingBox();
  expect(applyBox!.y + applyBox!.height).toBeLessThanOrEqual(851);

  // Switching to Preview must not remount the control tree: capture a node.
  const before = await page.evaluate(() => {
    (window as any).__editNode = document.querySelector('[data-testid="color-group"]');
    return true;
  });
  expect(before).toBe(true);
  await page.locator('label[for="mobile-view-preview"]').click();
  await expect(page.getByTestId('mobile-tab-preview')).toBeChecked();
  const sameNode = await page.evaluate(() =>
    (window as any).__editNode === document.querySelector('[data-testid="color-group"]'));
  expect(sameNode).toBe(true);

  await expect(page.getByTestId('image-canvas')).toBeVisible();
  await expect(page.getByTestId('preview-apply')).toBeVisible();
  const previewHeight = await page.locator('section').evaluate((element) => element.getBoundingClientRect().height);
  expect(previewHeight).toBeGreaterThan(600);

  const pageScroll = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    return main.scrollHeight - main.clientHeight;
  });
  expect(pageScroll).toBeLessThanOrEqual(1);

  await page.locator('label[for="mobile-view-edit"]').click();
  await expect(page.getByTestId('fine-tuning-toggle')).toBeVisible();
  await expect(page.getByTestId('fine-tuning-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('fine-tuning-toggle').click();
  await expect(page.getByTestId('fine-tuning-toggle')).toHaveAttribute('aria-expanded', 'true');
});

test('edit tab shows a hover preview of groups and parts', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(fixture);
  await expect(page.getByTestId('group-feature-chip').first()).toBeVisible({ timeout: 20_000 });

  await expect(page.getByTestId('hover-preview')).toHaveCount(0);
  await page.getByTestId('source-color').first().hover();
  await expect(page.getByTestId('hover-preview')).toBeVisible();
  expect(await page.getByTestId('hover-preview').innerText()).toContain('group-');

  await page.getByTestId('group-feature-chip').first().hover();
  expect(await page.getByTestId('hover-preview').innerText()).toContain('feature-');
});

test('tint preview and output recolour an achromatic group', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/green-ribbon.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  const firstGroup = page.getByTestId('color-group').first();
  await firstGroup.getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();

  const tintedSwatch = () => dialog.evaluate((root) => {
    const swatches = [...root.querySelectorAll('div[style*="background-color"]')].map(
      (element) => (element as HTMLElement).style.backgroundColor
    );
    return swatches[Math.floor(swatches.length / 2)];
  });
  const before = await tintedSwatch();
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('236');
  await dialog.getByRole('spinbutton', { name: 'Saturation', exact: true }).fill('56');
  await expect.poll(tintedSwatch).not.toBe(before);

  await dialog.getByRole('button', { name: /Apply Tint/i }).click();
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  let bluish = 0;
  for (let i = 0; i < output.data.length; i += 4) {
    const r = output.data[i], g = output.data[i + 1], b = output.data[i + 2];
    if (b > r * 1.05 && b > g * 1.02 && b > 100) bluish++;
  }
  expect(bluish).toBeGreaterThan(500);
});

test('neutral shading merges with its highlight and tints together', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  // The white cross and its grey shading must be one group.
  const cards = page.getByTestId('color-group');
  let whiteIndex = -1;
  for (let i = 0; i < await cards.count(); i++) {
    const text = (await cards.nth(i).getByTestId('source-color').textContent()).toLowerCase();
    const match = /#([0-9a-f]{6})/.exec(text);
    if (!match) continue;
    const n = parseInt(match[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (Math.max(r, g, b) - Math.min(r, g, b) < 20 && Math.max(r, g, b) > 150) whiteIndex = i;
  }
  expect(whiteIndex).toBeGreaterThanOrEqual(0);

  await cards.nth(whiteIndex).getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('236');
  await dialog.getByRole('spinbutton', { name: 'Saturation', exact: true }).fill('56');
  await dialog.getByRole('button', { name: /Apply Tint/i }).click();

  // The card swatch must show the tinted colour, not the original neutral.
  const swatch = await cards.nth(whiteIndex).evaluate((element) => {
    const target = element.querySelector('[data-testid="target-color"]') as HTMLElement;
    return getComputedStyle(target).backgroundColor;
  });
  const [sr, sg, sb] = swatch.match(/\d+/g)!.map(Number);
  expect(sb > sr && sb > sg).toBe(true);
});

test('picking only a hue tints an achromatic group', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  const cards = page.getByTestId('color-group');
  let whiteIndex = -1;
  for (let i = 0; i < await cards.count(); i++) {
    const text = (await cards.nth(i).getByTestId('source-color').textContent()).toLowerCase();
    const match = /#([0-9a-f]{6})/.exec(text);
    if (!match) continue;
    const n = parseInt(match[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (Math.max(r, g, b) - Math.min(r, g, b) < 20 && Math.max(r, g, b) > 150) whiteIndex = i;
  }
  expect(whiteIndex).toBeGreaterThanOrEqual(0);

  await cards.nth(whiteIndex).getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();
  // Only the hue slider is moved; saturation stays at its default 0.
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
  await dialog.getByRole('button', { name: /Apply Tint/i }).click();
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  const input = PNG.sync.read(readFileSync(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png')));
  const pixel = (d: { data: Uint8Array; width: number }, x: number, y: number) => {
    const i = (y * d.width + x) * 4;
    return [d.data[i], d.data[i + 1], d.data[i + 2]] as const;
  };
  const [sr, sg, sb] = pixel(input, 200, 100);
  const [r, g, b] = pixel(output, 200, 100);
  // The white cross centre must take the new hue, not stay neutral.
  expect(Math.abs(r - sr) + Math.abs(g - sg) + Math.abs(b - sb)).toBeGreaterThan(30);
  expect(g >= r && g >= b).toBe(true);

  // Internal fold lines must be tinted with the cross, not preserved as
  // if they were external ink outlines (which are kept original).
  const [fr, fg, fb] = pixel(input, 152, 103);
  const [tr, tg, tb] = pixel(output, 152, 103);
  expect(Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb)).toBeGreaterThan(30);

  // No neutral mid-tone pixels may remain inside the recoloured cross.
  let neutralRemaining = 0;
  for (let y = 10; y < 220; y++) {
    for (let x = 120; x < 305; x++) {
      const [pr, pg, pb] = pixel(output, x, y);
      const mx = Math.max(pr, pg, pb), mn = Math.min(pr, pg, pb);
      if (mx - mn < 15 && (pr + pg + pb) / 3 > 100) neutralRemaining++;
    }
  }
  expect(neutralRemaining).toBeLessThan(50);
});

test('tinting white does not recolour red or blue areas', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/union-jack-wave.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('recolor-mode-tint').click();
  await page.getByRole('button', { name: '1X', exact: true }).click();

  await page.getByTestId('color-group').first().getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
  await dialog.getByRole('button', { name: /Apply Tint/i }).click();
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  const input = PNG.sync.read(readFileSync(path.resolve(process.cwd(), 'tests/e2e/fixtures/union-jack-wave.png')));
  const pixel = (d: { data: Uint8Array; width: number }, x: number, y: number) => {
    const i = (y * d.width + x) * 4;
    return [d.data[i], d.data[i + 1], d.data[i + 2]] as const;
  };
  // Deep interiors (all four neighbours the same hue) must keep their hue.
  // Boundary antialiasing legitimately takes the tinted neighbour's colour.
  let redWrong = 0, blueWrong = 0;
  for (let y = 2; y < input.height - 2; y++) {
    for (let x = 2; x < input.width - 2; x++) {
      const s = pixel(input, x, y);
      const isRed = s[0] > s[1] * 1.6 && s[0] > s[2] * 1.6 && s[0] > 80;
      const isBlue = s[2] > s[0] * 1.5 && s[2] > s[1] * 1.3 && s[2] > 60;
      if (!isRed && !isBlue) continue;
      const neighbours = [
        pixel(input, x - 2, y), pixel(input, x + 2, y),
        pixel(input, x, y - 2), pixel(input, x, y + 2),
      ];
      if (!neighbours.every((n) => isRed ? n[0] > n[1] * 1.6 : n[2] > n[0] * 1.5)) continue;
      const o = pixel(output, x, y);
      if (isRed && (o[1] > o[0] * 1.2 || o[2] > o[0] * 1.2)) redWrong++;
      if (isBlue && (o[0] > o[2] * 1.2 || o[1] > o[2] * 1.2)) blueWrong++;
    }
  }
  expect(redWrong).toBeLessThan(50);
  expect(blueWrong).toBeLessThan(50);

  // The specific boundary pixel that was wrongly turning blue must now take
  // the white group's green tint.
  const boundary = pixel(output, 188, 0);
  expect(boundary[1] > boundary[0] && boundary[1] > boundary[2]).toBe(true);

  // And a deep-blue pixel near the top edge must stay blue, not turn green.
  const deepBlue = pixel(output, 57, 2);
  expect(deepBlue[2] > deepBlue[0] && deepBlue[2] > deepBlue[1]).toBe(true);
});

test('hover preview does not shift the hovered element', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/anime-portrait.png'));
  await expect(page.getByTestId('group-feature-chip').first()).toBeVisible({ timeout: 20_000 });

  const chip = page.getByTestId('group-feature-chip').first();
  const before = (await chip.boundingBox())!;
  await chip.hover();
  await expect(page.getByTestId('hover-preview')).toBeVisible();
  const after = (await chip.boundingBox())!;
  expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(before.x - after.x)).toBeLessThanOrEqual(1);
});

test('original and processed stay in the same position for A/B comparison', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(fixture);
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 120_000 });

  await page.locator('label[for="mobile-view-preview"]').click();
  await page.waitForTimeout(200);
  const processed = (await page.getByRole('img', { name: 'Cleaned' }).boundingBox())!;
  await page.getByRole('button', { name: 'Original' }).click();
  await page.waitForTimeout(200);
  const original = (await page.getByTestId('image-canvas').boundingBox())!;

  expect(original).not.toBeNull();
  expect(Math.abs(original.x - processed.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(original.y - processed.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(original.width - processed.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(original.height - processed.height)).toBeLessThanOrEqual(1);

  // Download must be reachable from Preview without returning to Edit.
  await expect(page.getByTestId('preview-download')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('preview-download').click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/-irodori\./);
});

test('recolouring edges does not leave chromatic fringes', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();
  await page.getByTestId('recolor-mode-palette').click();

  const cards = page.getByTestId('color-group');
  for (let i = 0; i < await cards.count(); i++) {
    const text = (await cards.nth(i).getByTestId('source-color').textContent()).toLowerCase();
    const match = /#([0-9a-f]{6})/.exec(text);
    if (!match) continue;
    const n = parseInt(match[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (r > g * 1.2 && r > b * 1.2) {
      await cards.nth(i).getByTestId('target-color').click();
      await page.getByLabel('Hex color').fill('#00ff00');
      await page.getByLabel('Hex color').press('Enter');
      await page.getByRole('button', { name: /apply color/i }).click();
    }
  }
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });

  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  let leftoverRed = 0;
  for (let i = 0; i < output.data.length; i += 4) {
    const r = output.data[i], g = output.data[i + 1], b = output.data[i + 2];
    if (r > g * 1.2 && r > b * 1.2) leftoverRed++;
  }
  expect(leftoverRed).toBeLessThan(100);
});

test('tint mode preserves antialiased edges', async ({ page }) => {
  test.setTimeout(120_000);
  const source = path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png');
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(source);
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  const cards = page.getByTestId('color-group');
  for (let i = 0; i < await cards.count(); i++) {
    const text = (await cards.nth(i).getByTestId('source-color').textContent()).toLowerCase();
    const match = /#([0-9a-f]{6})/.exec(text);
    if (!match) continue;
    const n = parseInt(match[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (r > g * 1.6 && r > b * 1.6) {
      await cards.nth(i).getByTestId('target-color').click();
      const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
      await dialog.waitFor();
      await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
      await dialog.getByRole('button', { name: /Apply Tint/i }).click();
    }
  }

  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  const input = PNG.sync.read(readFileSync(source));

  const lum = (d: Uint8Array, i: number) => (d[i] * 306 + d[i + 1] * 601 + d[i + 2] * 117) >> 10;
  const antialiasRatio = (png: { data: Uint8Array; width: number; height: number }) => {
    let edges = 0, intermediate = 0;
    for (let y = 2; y < png.height - 2; y++) {
      for (let x = 2; x < png.width - 2; x++) {
        const o = (y * png.width + x) * 4;
        const l = lum(png.data, o);
        let min = 255, max = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const v = lum(png.data, ((y + dy) * png.width + (x + dx)) * 4);
            min = Math.min(min, v);
            max = Math.max(max, v);
          }
        }
        const range = max - min;
        if (range < 40) continue;
        edges++;
        if (l > min + range * 0.2 && l < max - range * 0.2) intermediate++;
      }
    }
    return intermediate / edges;
  };

  expect(antialiasRatio(output)).toBeGreaterThanOrEqual(antialiasRatio(input) * 0.9);

  // Faint reddish antialias pixels must take the tinted group's hue, not leak
  // through as red specks along the white edge.
  let reddishFringe = 0;
  for (let i = 0; i < output.data.length; i += 4) {
    const r = output.data[i], g = output.data[i + 1], b = output.data[i + 2];
    if (r > g * 1.05 && r > b * 1.05 && r > 30) reddishFringe++;
  }
  expect(reddishFringe).toBeLessThan(100);
});

test('tinting a chromatic area does not tint neutral white areas', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png'));
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  const cards = page.getByTestId('color-group');
  // The dominant red group is first. Tint it green.
  await cards.first().getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();
  expect(await dialog.getByRole('checkbox', { name: 'Tint greys and white' }).count()).toBe(0);
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
  await dialog.getByRole('button', { name: /Apply Tint/i }).click();

  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const output = PNG.sync.read(readFileSync(await (await downloadPromise).path()));
  const input = PNG.sync.read(readFileSync(path.resolve(process.cwd(), 'tests/e2e/fixtures/red-cross.png')));

  const pixel = (d: { data: Uint8Array; width: number }, x: number, y: number) => {
    const i = (y * d.width + x) * 4;
    return [d.data[i], d.data[i + 1], d.data[i + 2]] as const;
  };
  const [sr, sg, sb] = pixel(input, 200, 100);
  const [or_, og, ob] = pixel(output, 200, 100);
  // The white cross must stay white; only the red banner changes.
  expect(Math.abs(sr - or_) + Math.abs(sg - og) + Math.abs(sb - ob)).toBeLessThanOrEqual(12);
  const [br, bg, bb] = pixel(input, 10, 10);
  const [odr, odg, odb] = pixel(output, 10, 10);
  // A red pixel (r >> g,b) must become green (g >> r,b).
  expect(br > bg && br > bb).toBe(true);
  expect(odg > odr && odg > odb).toBe(true);
});

test('thin dark outlines are preserved through tinting', async ({ page }) => {
  test.setTimeout(120_000);
  const source = path.resolve(process.cwd(), 'tests/e2e/fixtures/anime-portrait.png');
  await page.goto('/');
  await page.getByTestId('image-upload').setInputFiles(source);
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1X', exact: true }).click();

  // Tint every group to a bright colour: any thin dark outline that survives
  // must have been preserved structurally, not by colour luck.
  const cards = page.getByTestId('color-group');
  for (let i = 0; i < await cards.count(); i++) {
    await cards.nth(i).getByTestId('target-color').click();
    if (await page.getByRole('dialog', { name: 'Tint Settings' }).count()) {
      const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
      await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('280');
      await dialog.getByRole('button', { name: /Apply Tint/i }).click();
    } else {
      await page.getByLabel('Hex color').fill('#b09cff');
      await page.getByLabel('Hex color').press('Enter');
      await page.getByRole('button', { name: /apply color/i }).click();
    }
  }

  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-button').click();
  const outputPath = await downloadPromise;
  const { PNG } = await import('pngjs');
  const { readFileSync } = await import('node:fs');
  const output = PNG.sync.read(readFileSync(await outputPath.path()));
  const input = PNG.sync.read(readFileSync(source));

  // Identify outline pixels in the source: darker than 3 of 4 neighbours.
  // They should keep their ORIGINAL colour, not merely be "dark" — tinting
  // every group means any recolour is visible as a colour difference.
  const lum = (d: Uint8Array, i: number) => (d[i] * 306 + d[i + 1] * 601 + d[i + 2] * 117) >> 10;
  let outlines = 0, preserved = 0;
  const w = input.width;
  for (let y = 1; y < input.height - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const o = i * 4;
      const l = lum(input.data, o);
      let darker = 0;
      for (const n of [o - 4, o + 4, o - w * 4, o + w * 4]) {
        if (l + 30 < lum(input.data, n)) darker++;
      }
      if (darker < 3) continue;
      outlines++;
      const diff = Math.abs(input.data[o] - output.data[o])
        + Math.abs(input.data[o + 1] - output.data[o + 1])
        + Math.abs(input.data[o + 2] - output.data[o + 2]);
      if (diff <= 12) preserved++;
    }
  }
  expect(outlines).toBeGreaterThan(500);
  expect(preserved / outlines).toBeGreaterThan(0.6);
});
