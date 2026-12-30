import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const SAVE = (quality) => ({
  version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
  position: { x: 0, y: 0, z: 38 },
  settings: { language: 'en', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality, muted: true, reducedMotion: true },
});

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const report = {};

async function boot(context, quality, query = '') {
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript((save) => { localStorage.setItem('our-new-year-island:v1', JSON.stringify(save)); }, SAVE(quality));
  await page.goto(`http://127.0.0.1:5173/${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 240000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 240000 });
  await page.waitForFunction(() => document.querySelector('#boot-screen')?.hidden === true && document.querySelector('#hud')?.hidden === false, null, { timeout: 240000 });
  // The software renderer can be slow; wait for some rendered frames if possible.
  try {
    await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 90000 });
  } catch { /* fps may stay 0 under heavy SwiftShader load; state checks below still apply */ }
  await page.waitForTimeout(2400);
  return { page, errors };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const state = window.__island.getState();
    return {
      mode: state.mode,
      water: state.water,
      ibl: state.ibl ? { enabled: state.ibl.enabled, size: state.ibl.size, intensity: state.ibl.intensity } : null,
      postfx: { quality: state.postfx?.quality, passOrder: state.postfx?.passOrder },
      render: state.render,
      fps: state.fps,
      errors: 0,
    };
  });
}

async function pixelDiff(page, pathA, pathB) {
  const a = `data:image/png;base64,${(await fs.readFile(pathA)).toString('base64')}`;
  const b = `data:image/png;base64,${(await fs.readFile(pathB)).toString('base64')}`;
  return page.evaluate(async ({ a, b }) => {
    const load = (src) => new Promise((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('decode failed')); img.src = src;
    });
    const [imgA, imgB] = await Promise.all([load(a), load(b)]);
    if (imgA.width !== imgB.width || imgA.height !== imgB.height) return { error: 'size mismatch' };
    const w = imgA.width, h = imgA.height;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgA, 0, 0);
    const dataA = ctx.getImageData(0, 0, w, h).data;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(imgB, 0, 0);
    const dataB = ctx.getImageData(0, 0, w, h).data;
    let sum = 0, changed = 0, pixels = 0, lumA = 0, lumB = 0, brighter = 0;
    for (let i = 0; i < dataA.length; i += 4) {
      const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
      const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
      const d = Math.abs(la - lb);
      sum += d; lumA += la; lumB += lb;
      if (d > 18) changed += 1;
      if (lb > la + 12) brighter += 1;
      pixels += 1;
    }
    // Sea strip above the dock/HUD: horizon to lower-mid frame, left of the map.
    let wChanged = 0, wPixels = 0, wSum = 0, wLumA = 0, wLumB = 0;
    const y0 = Math.round(h * 0.22), y1 = Math.round(h * 0.50);
    const x0 = Math.round(w * 0.02), x1 = Math.round(w * 0.78);
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * w + x) * 4;
        const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
        const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
        const d = Math.abs(la - lb);
        wSum += d; wLumA += la; wLumB += lb; wPixels += 1;
        if (d > 14) wChanged += 1;
      }
    }
    return {
      width: w, height: h,
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      meanLuminanceBefore: +(lumA / pixels).toFixed(2),
      meanLuminanceAfter: +(lumB / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      brighterPixelsPercent: +(brighter / pixels * 100).toFixed(1),
      water: {
        changedPixelsPercent: +(wChanged / wPixels * 100).toFixed(1),
        meanAbsLuminanceDiff: +(wSum / wPixels).toFixed(2),
        meanLuminanceBefore: +(wLumA / wPixels).toFixed(2),
        meanLuminanceAfter: +(wLumB / wPixels).toFixed(2),
      },
    };
  }, { a, b });
}

/** Travel to the harbour and turn the camera to face the open sea. */
async function captureSeaView(context, query, path) {
  const { page } = await boot(context, 'low', query);
  await page.evaluate(() => document.querySelector('[data-travel="boat"]').click());
  await page.waitForFunction(() => document.querySelector('#travel-overlay')?.hidden === true && window.__island?.getState()?.position?.z > 70, null, { timeout: 240000, polling: 300 });
  await page.waitForTimeout(1000);
  const dragBy = async (dx) => {
    await page.mouse.move(820, 500);
    await page.mouse.down();
    for (let i = 1; i <= 6; i += 1) await page.mouse.move(820 + (dx * i) / 6, 500);
    await page.mouse.up();
    await page.waitForTimeout(400);
  };
  await dragBy(-700);
  await dragBy(-140);
  await page.waitForTimeout(1800);
  const water = await page.evaluate(() => window.__island.getState().water);
  await page.screenshot({ path, timeout: 240000 });
  await context.close();
  return water;
}

try {
  // --- Desktop low (mobile-first default) ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  const page = desktop.page;
  report.desktopLow = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/water-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow.state.water), JSON.stringify(report.desktopLow.state.render));
  assert.equal(report.desktopLow.errors.length, 0, desktop.errors.join('\n'));
  assert.equal(report.desktopLow.state.water.mode, 'gerstner-planar-flow');
  assert.equal(report.desktopLow.state.water.planarReflection, true, 'planar reflection must be active on low');
  assert.equal(report.desktopLow.state.water.flowMap, true, 'flow map must be generated on low');
  assert.equal(report.desktopLow.state.water.gerstnerWaves, 3);
  assert.deepEqual(report.desktopLow.state.water.reflectionSize, [512, 320]);
  assert.ok(report.desktopLow.state.water.waveAmplitude > 0.3, 'Gerstner waves must have real amplitude');

  // --- Desktop high via Settings UI ---
  await page.locator('#settings-button').click();
  await page.locator('#graphics-quality').selectOption('high');
  await page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await page.waitForTimeout(2800);
  report.desktopHigh = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/water-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh.state.water), JSON.stringify(report.desktopHigh.state.render));
  assert.equal(report.desktopHigh.state.water.gerstnerWaves, 4);
  assert.deepEqual(report.desktopHigh.state.water.reflectionSize, [768, 480]);
  assert.equal(report.desktopHigh.state.water.quality, 'high');
  assert.equal(report.desktopHigh.state.water.planarReflection, true);
  await desktopContext.close();

  // --- Mobile touch viewport, low quality ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/water-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow.state.water));
  assert.equal(report.mobileLow.errors.length, 0, mobile.errors.join('\n'));
  assert.equal(report.mobileLow.state.water.planarReflection, true, 'planar reflection must be on for mobile low');
  assert.equal(report.mobileLow.state.water.flowMap, true);
  assert.deepEqual(report.mobileLow.state.water.reflectionSize, [195, 422]);
  await mobileContext.close();

  // --- Legacy water A/B control (same build, same viewport, ?water=legacy) ---
  const legacyContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const legacy = await boot(legacyContext, 'low', '?water=legacy');
  report.legacyLow = { state: await snapshot(legacy.page), errors: legacy.errors };
  await legacy.page.screenshot({ path: 'test-results/screenshots/water-legacy-low.png', timeout: 240000 });
  console.log('LEGACY_LOW', JSON.stringify(report.legacyLow.state.water));
  assert.equal(report.legacyLow.errors.length, 0, legacy.errors.join('\n'));
  assert.equal(report.legacyLow.state.water.mode, 'legacy');
  assert.equal(report.legacyLow.state.water.planarReflection, false);
  assert.equal(report.legacyLow.state.water.gerstnerWaves, 0);
  await legacyContext.close();

  // --- Visual difference: same-build sea-facing harbour view, legacy vs new ---
  const seaContextA = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const seaLegacy = await captureSeaView(seaContextA, '?water=legacy', 'test-results/screenshots/water-sea-legacy.png');
  const seaContextB = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const seaNew = await captureSeaView(seaContextB, '', 'test-results/screenshots/water-sea-new.png');
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    legacyVsNewSea: await pixelDiff(diffPage, 'test-results/screenshots/water-sea-legacy.png', 'test-results/screenshots/water-sea-new.png'),
    seaLegacyWater: seaLegacy,
    seaNewWater: seaNew,
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));

  for (const key of ['desktopLow', 'desktopHigh', 'mobileLow']) {
    assert.equal(report[key].errors.length, 0, `${key}: ${report[key].errors.join('\n')}`);
  }
  assert.equal(report.visualDiff.legacyVsNewSea?.error, undefined, 'legacy vs new sea diff must be computable');
  assert.ok(report.visualDiff.legacyVsNewSea.water.changedPixelsPercent >= 8, `expected visible sea change, got ${report.visualDiff.legacyVsNewSea.water.changedPixelsPercent}% changed water pixels`);
  await fs.writeFile('test-results/water-verification.json', JSON.stringify(report, null, 2));
  console.log('WATER_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
