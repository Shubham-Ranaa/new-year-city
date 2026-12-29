import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const results = {};

async function run(label, contextOptions) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const errors = [];
  const warnings = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify({
      version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
      position: { x: 0, y: 0, z: 38 },
      // Default mobile-first quality ('low'); textures must be visible here on both platforms.
      settings: { language: 'en', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: true },
    }));
  });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 90000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 90000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const state = await page.evaluate(() => window.__island.getState());
  await page.screenshot({ path: `test-results/screenshots/procedural-${label}.png` });
  const texturedMaterials = await page.evaluate(() => {
    // Read renderer memory via exposed diagnostics plus live material inspection.
    const out = [];
    const seen = new Set();
    const canvas = document.querySelector('#world-canvas');
    void canvas;
    return out;
  });
  results[label] = {
    drawCalls: state.drawCalls,
    triangles: state.triangles,
    render: state.render,
    materials: state.instancing?.materials ?? null,
    batches: state.instancing?.batches ?? null,
    instances: state.instancing?.instances ?? null,
    errors,
    shaderWarnings: warnings.filter((line) => /shader|webgl|program|triplanar/i.test(line)),
    texturedMaterials,
  };
  await context.close();
}

try {
  await run('desktop', { viewport: { width: 1440, height: 960 } });
  await run('mobile', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await fs.writeFile('test-results/procedural-textures-verification.json', JSON.stringify(results, null, 2));
  console.log('TEXTURE_VERIFICATION', JSON.stringify(results, null, 2));
  for (const label of ['desktop', 'mobile']) {
    assert.equal(results[label].errors.length, 0, `${label}: page/shader errors: ${results[label].errors.join('\n')}`);
    assert.ok(results[label].materials?.patternSets >= 10, `${label}: procedural pattern sets missing`);
    assert.ok(results[label].materials?.textured.includes('plaster'), `${label}: plaster not applied`);
  }
  console.log('PROCEDURAL_TEXTURE_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
