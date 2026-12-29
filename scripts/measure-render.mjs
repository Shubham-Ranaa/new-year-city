import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';

const label = process.argv[2] ?? 'render';
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(90000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify({
      version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
      position: { x: 0, y: 0, z: 38 },
      settings: { language: 'en', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: true },
    }));
  });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 90000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 90000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const low = await page.evaluate(() => window.__island.getState());
  const result = {
    label,
    capturedAt: new Date().toISOString(),
    quality: 'low',
    drawCalls: low.drawCalls,
    triangles: low.triangles,
    instancing: low.instancing ?? null,
    camera: low.camera,
    render: low.render ?? null,
  };
  await fs.writeFile(`test-results/${label}.json`, JSON.stringify(result, null, 2));
  await page.screenshot({ path: `test-results/screenshots/${label}.png` });
  console.log('RENDER_STATS', JSON.stringify(result, null, 2));
  if (errors.length) throw new Error(`Page errors: ${errors.join('\n')}`);
} finally {
  await browser.close();
}
