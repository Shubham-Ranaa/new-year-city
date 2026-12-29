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

async function boot(context, quality) {
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript((save) => { localStorage.setItem('our-new-year-island:v1', JSON.stringify(save)); }, SAVE(quality));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 240000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 240000 });
  // Wait for the actual HUD to be on screen, not just state === 'roam'.
  await page.waitForFunction(() => document.querySelector('#boot-screen')?.hidden === true && document.querySelector('#hud')?.hidden === false, null, { timeout: 240000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 240000 });
  await page.mouse.move(30, 300);
  await page.waitForTimeout(2600);
  return { page, errors };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const state = window.__island.getState();
    return {
      mode: state.mode,
      ibl: state.ibl,
      postfx: { quality: state.postfx?.quality, passOrder: state.postfx?.passOrder },
      shadows: state.shadows,
      render: state.render,
      fps: state.fps,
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
    const canvas = document.createElement('canvas');
    canvas.width = imgA.width; canvas.height = imgA.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgA, 0, 0);
    const dataA = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgB, 0, 0);
    const dataB = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0, changed = 0, pixels = 0, lumA = 0, lumB = 0, brighter = 0, warmer = 0;
    for (let i = 0; i < dataA.length; i += 4) {
      const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
      const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
      const d = Math.abs(la - lb);
      sum += d; lumA += la; lumB += lb;
      if (d > 18) changed += 1;
      if (lb > la + 12) brighter += 1;
      if (dataB[i] - dataB[i + 2] > dataA[i] - dataA[i + 2] + 16) warmer += 1;
      pixels += 1;
    }
    return {
      width: imgA.width, height: imgA.height,
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      meanLuminanceBefore: +(lumA / pixels).toFixed(2),
      meanLuminanceAfter: +(lumB / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      brighterPixelsPercent: +(brighter / pixels * 100).toFixed(1),
      warmerPixelsPercent: +(warmer / pixels * 100).toFixed(1),
    };
  }, { a, b });
}

try {
  // --- Desktop low (mobile-first default) ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  const page = desktop.page;
  report.desktopLow = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/ibl-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow));
  assert.equal(report.desktopLow.state.ibl?.enabled, true, 'IBL environment map must be baked and enabled on low quality');
  assert.equal(report.desktopLow.state.ibl.source, 'procedural-sky-pmrem');
  assert.ok(report.desktopLow.state.ibl.size >= 64, 'PMREM probe must have a real baked size');
  assert.ok(report.desktopLow.state.ibl.intensity > 0.8, 'IBL must noticeably contribute at sunset');

  // --- Desktop high via Settings UI ---
  await page.locator('#settings-button').click();
  await page.locator('#graphics-quality').selectOption('high');
  await page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await page.waitForTimeout(2800);
  await page.mouse.move(30, 300);
  report.desktopHigh = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/ibl-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh));
  assert.equal(report.desktopHigh.state.postfx.quality, 'high');
  await desktopContext.close();

  // --- Mobile touch viewport, low quality ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/ibl-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow));
  assert.equal(report.mobileLow.state.ibl?.enabled, true, 'IBL must be enabled on mobile low quality');
  await mobileContext.close();

  // --- Before/after visual difference against pre-IBL screenshots ---
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    desktopLow: await pixelDiff(diffPage, 'test-results/screenshots/ao-desktop-low.png', 'test-results/screenshots/ibl-desktop-low.png'),
    desktopHigh: await pixelDiff(diffPage, 'test-results/screenshots/ao-desktop-high.png', 'test-results/screenshots/ibl-desktop-high.png'),
    mobileLow: await pixelDiff(diffPage, 'test-results/screenshots/ao-mobile-low.png', 'test-results/screenshots/ibl-mobile-low.png'),
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));

  for (const key of ['desktopLow', 'desktopHigh', 'mobileLow']) {
    assert.equal(report[key].errors.length, 0, `${key}: ${report[key].errors.join('\n')}`);
    const diff = report.visualDiff[key];
    assert.equal(diff.error, undefined, `${key}: ${diff.error}`);
    assert.ok(diff.changedPixelsPercent >= 12, `${key}: expected obvious visible change, got ${diff.changedPixelsPercent}% changed pixels`);
    assert.ok(diff.meanAbsLuminanceDiff >= 4, `${key}: expected mean luminance shift >= 4, got ${diff.meanAbsLuminanceDiff}`);
  }
  await fs.writeFile('test-results/ibl-verification.json', JSON.stringify(report, null, 2));
  console.log('IBL_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
