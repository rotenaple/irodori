import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';

/**
 * A dark chromatic region can be assigned to a mostly-neutral *dark* colour
 * group at tight grouping. Retinting an adjacent pale chromatic group must
 * not recolour that region: identity tints are no-ops and only light neutral
 * surfaces may yield their antialias fringe.
 */
test('retinting a pale group leaves an adjacent dark iris blue', async ({ page }) => {
  test.setTimeout(180_000);

  const width = 60, height = 60;
  const dark = { r: 15, g: 58, b: 78 };   // #0f3a4e
  const pale = { r: 159, g: 204, b: 239 }; // #9fccef
  const image = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = x < 30 ? dark : pale;
      const i = (y * width + x) * 4;
      image.data[i] = c.r; image.data[i + 1] = c.g; image.data[i + 2] = c.b; image.data[i + 3] = 255;
    }
  }
  const dataUrl = `data:image/png;base64,${PNG.sync.write(image).toString('base64')}`;

  const identity = {
    hue: 303, saturation: 0, lightness: 0, hueForce: 100, saturationForce: 100,
    lightnessForce: 100, representativeHex: '#4e4948', isIdentity: true, groupHasHue: false,
  };
  const tint = {
    hue: 111, saturation: 0, lightness: 0, hueForce: 100, saturationForce: 100,
    lightnessForce: 100, representativeHex: '#9fccef', groupHasHue: true,
  };
  const darkGroup = {
    id: 'g-dark',
    members: [{ hex: '#0f3a4e', rgb: dark, count: 1800 }],
    totalCount: 1800, representativeHex: '#4e4948', baseHue: 303,
  };
  const paleGroup = {
    id: 'g-pale',
    members: [{ hex: '#9fccef', rgb: pale, count: 1800 }],
    totalCount: 1800, representativeHex: '#9fccef', baseHue: 206.5,
  };
  const palette = [
    { ...dark, hex: '#0f3a4e', id: 'g-dark' },
    { ...pale, hex: '#9fccef', id: 'g-pale' },
  ];

  const config = {
    schema: 'irodori-debug', version: 1, createdAt: new Date().toISOString(), appVersion: '1.0.0',
    source: { fileName: 'iris.png', isSvg: false, width, height, sizeBytes: 100, dataUrl, svgContent: null },
    parameters: {
      upscaleFactor: 1, denoiseRadius: 0, edgeProtection: 0,
      disablePostProcessing: false, disableRecoloring: false, disableScaling: false,
      palette, colorGroups: [darkGroup, paleGroup], disabledGroups: [],
      smoothingLevels: 50, vertexInertia: 100, alphaSmoothness: 0,
      preserveTransparency: false, hasTransparency: false, recolorMode: 'tint',
      tintOverrides: { 'g-dark': identity, 'g-pale': tint }, regions: [],
      sourceWidth: width, sourceHeight: height,
    },
    session: {
      recolorMode: 'tint', groupingDistance: 15, features: [], imageDimensions: { width, height },
      totalSamples: 3600,
      fullColorList: [
        { hex: '#0f3a4e', rgb: dark, count: 1800 },
        { hex: '#9fccef', rgb: pale, count: 1800 },
      ],
      groupState: {
        colorGroups: [darkGroup, paleGroup], regions: [], manualLayerIds: [],
        selectedInGroup: { 'g-dark': '#0f3a4e', 'g-pale': '#9fccef' },
        enabledGroupIds: ['g-dark', 'g-pale'], colorOverrides: {},
        tintOverrides: { 'g-pale': { hue: 111, saturation: 0, lightness: 0, hueForce: 100, saturationForce: 100, lightnessForce: 100 } },
        supergroups: [],
      },
    },
  };

  await page.goto('/?debug=1');
  await page.getByTestId('debug-import').setInputFiles({
    name: 'iris-config.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(config)),
  });
  await expect(page.getByTestId('debug-status')).toContainText(/Loaded iris-config.json/);
  await page.getByTestId('apply-button').click();
  await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 60_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-button').click(),
  ]);
  const output = PNG.sync.read(readFileSync(await download.path()));
  const pixel = (x: number, y: number) => {
    const i = (y * output.width + x) * 4;
    return [output.data[i], output.data[i + 1], output.data[i + 2]];
  };

  // Deep inside the dark region: must stay blue, not take the retint.
  const iris = pixel(10, 30);
  expect(iris[2] > iris[0] * 1.4 && iris[2] > iris[1]).toBe(true);
  // The pale region must still take the new green hue.
  const highlight = pixel(50, 30);
  expect(highlight[1] > highlight[0] && highlight[1] > highlight[2]).toBe(true);
});
