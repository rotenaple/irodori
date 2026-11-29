import { expect, test } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const fixture = path.resolve(process.cwd(), 'tests/e2e/fixtures/union-jack-wave.png');

async function applyGreenTint(page: import('@playwright/test').Page) {
  await page.getByTestId('image-upload').setInputFiles(fixture);
  await expect(page.getByTestId('color-group').first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('recolor-mode-tint').click();
  await page.getByRole('button', { name: '1X', exact: true }).click();

  await page.getByTestId('color-group').first().getByTestId('target-color').click();
  const dialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await dialog.waitFor();
  await dialog.getByRole('spinbutton', { name: 'Hue', exact: true }).fill('120');
  await dialog.getByRole('spinbutton', { name: 'Saturation', exact: true }).fill('60');
  await dialog.getByRole('button', { name: /Apply Tint/i }).click();

  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const download = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-button').click(),
  ]).then(([d]) => d);
  return readFileSync(await download.path());
}

test('debug mode exports an exact config that can be replayed', async ({ page }) => {
  test.setTimeout(240_000);

  // The panel is opt-in via the header toggle (and via ?debug=1).
  await page.goto('/');
  await page.getByTestId('debug-toggle').click();
  await expect(page.getByTestId('debug-panel')).toBeVisible();

  const firstOutput = await applyGreenTint(page);

  // Export: the snapshot must embed the exact parameters and source raster.
  const [configDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('debug-export').click(),
  ]);
  const configText = readFileSync(await configDownload.path(), 'utf8');
  const config = JSON.parse(configText);
  expect(configDownload.suggestedFilename()).toMatch(/-irodori-debug\.json$/);
  expect(config.schema).toBe('irodori-debug');
  expect(config.version).toBe(1);
  expect(config.parameters.recolorMode).toBe('tint');
  expect(Object.values(config.parameters.tintOverrides).some((tint: any) => tint.hue === 120)).toBe(true);
  expect(config.source.dataUrl).toMatch(/^data:image\/png;base64,/);
  expect(config.source.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(config.session.groupState.colorGroups.length).toBeGreaterThan(0);
  await expect(page.getByTestId('debug-status')).toContainText(/Exported/);

  // Reload into a clean session, then load the snapshot back.
  await page.goto('/?debug=1');
  await expect(page.getByTestId('debug-panel')).toBeVisible();
  await page.getByTestId('debug-import').setInputFiles({
    name: 'report.json',
    mimeType: 'application/json',
    buffer: Buffer.from(configText),
  });
  await expect(page.getByTestId('debug-status')).toContainText(/Loaded report.json/);

  // The restored state must be the reported one — not a fresh auto-analysis.
  await expect(page.getByTestId('recolor-mode-tint')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('color-group')).toHaveCount(config.session.groupState.colorGroups.length);
  await page.getByTestId('color-group').first().getByTestId('target-color').click();
  const restoredDialog = page.getByRole('dialog', { name: 'Tint Settings' });
  await restoredDialog.waitFor();
  await expect(restoredDialog.getByRole('spinbutton', { name: 'Hue', exact: true })).toHaveValue('120');
  await restoredDialog.getByRole('button', { name: 'Close tint settings' }).click();

  // Reprocessing the replayed config must yield pixel-identical output.
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const [secondDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-button').click(),
  ]);
  const secondOutput = readFileSync(await secondDownload.path());

  const { PNG } = await import('pngjs');
  const a = PNG.sync.read(firstOutput);
  const b = PNG.sync.read(secondOutput);
  expect([b.width, b.height]).toEqual([a.width, a.height]);
  expect(Buffer.from(b.data)).toEqual(Buffer.from(a.data));
});
