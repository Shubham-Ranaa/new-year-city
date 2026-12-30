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
  await page.addInitScript((save) => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify(save));
  }, SAVE(quality));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 240000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 240000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 240000 });
  await page.waitForTimeout(2400);
  return { page, errors };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const state = window.__island.getState();
    return {
      mode: state.mode,
      drawCalls: state.drawCalls,
      triangles: state.triangles,
      render: state.render,
      postfx: state.postfx,
      shadows: state.shadows,
      fps: state.fps,
    };
  });
}

async function pixelDiff(page, pathA, pathB) {
  const a = `data:image/png;base64,${(await fs.readFile(pathA)).toString('base64')}`;
  const b = `data:image/png;base64,${(await fs.readFile(pathB)).toString('base64')}`;
  return page.evaluate(async ({ a, b }) => {
    const load = (src) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image decode failed'));
      img.src = src;
    });
    const [imgA, imgB] = await Promise.all([load(a), load(b)]);
    if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
      return { error: `size mismatch ${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height}` };
    }
    const canvas = document.createElement('canvas');
    canvas.width = imgA.width; canvas.height = imgA.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgA, 0, 0);
    const dataA = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgB, 0, 0);
    const dataB = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0, changed = 0, darker = 0, pixels = 0, lumA = 0, lumB = 0;
    for (let i = 0; i < dataA.length; i += 4) {
      const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
      const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
      const d = Math.abs(la - lb);
      sum += d; lumA += la; lumB += lb;
      if (d > 18) changed += 1;
      if (lb < la - 12) darker += 1;
      pixels += 1;
    }
    return {
      width: imgA.width, height: imgA.height,
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      meanLuminanceBefore: +(lumA / pixels).toFixed(2),
      meanLuminanceAfter: +(lumB / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      darkenedPixelsPercent: +(darker / pixels * 100).toFixed(1),
    };
  }, { a, b });
}

try {
  // --- Desktop low (mobile-first default) ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  report.desktopLow = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/ao-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify({ postfx: report.desktopLow.state.postfx, shadows: report.desktopLow.state.shadows, render: report.desktopLow.state.render, errors: desktop.errors }));
  assert.equal(report.desktopLow.state.postfx.ao?.enabled, true, 'AO must be enabled on low quality');
  assert.equal(report.desktopLow.state.postfx.bloom?.enabled, true, 'bloom must remain enabled');
  assert.equal(report.desktopLow.state.postfx.passOrder.join(','), 'render,ao,bloom,godrays,grade,output');
  assert.equal(report.desktopLow.state.shadows?.enabled, true, 'soft shadows must be enabled on low');
  assert.equal(report.desktopLow.state.shadows?.mapSize, 1024);
  assert.equal(report.desktopLow.state.postfx.ao.blendIntensity, 1.75);

  // --- Desktop high via Settings UI ---
  await desktop.page.locator('#settings-button').click();
  await desktop.page.locator('#graphics-quality').selectOption('high');
  await desktop.page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await desktop.page.waitForTimeout(2800);
  report.desktopHigh = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/ao-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify({ postfx: report.desktopHigh.state.postfx, shadows: report.desktopHigh.state.shadows, render: report.desktopHigh.state.render, errors: desktop.errors }));
  assert.equal(report.desktopHigh.state.postfx.ao.resolutionScale, 0.75);
  assert.equal(report.desktopHigh.state.postfx.ao.blendIntensity, 1.95);
  assert.equal(report.desktopHigh.state.shadows?.mapSize, 2048);
  assert.equal(report.desktopHigh.state.postfx.quality, 'high');
  await desktopContext.close();

  // --- Mobile touch viewport, low quality ---
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  });
  const mobile = await boot(mobileContext, 'low');
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/ao-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify({ postfx: report.mobileLow.state.postfx, shadows: report.mobileLow.state.shadows, render: report.mobileLow.state.render, errors: mobile.errors }));
  assert.equal(report.mobileLow.state.postfx.ao?.enabled, true, 'AO must be enabled on mobile low');
  assert.equal(report.mobileLow.state.shadows?.enabled, true, 'shadows must be enabled on mobile low');
  await mobileContext.close();

  // --- Before/after visual difference against the pre-AO bloom screenshots ---
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    desktopLow: await pixelDiff(diffPage, 'test-results/screenshots/bloom-desktop-low.png', 'test-results/screenshots/ao-desktop-low.png'),
    desktopHigh: await pixelDiff(diffPage, 'test-results/screenshots/bloom-desktop-high.png', 'test-results/screenshots/ao-desktop-high.png'),
    mobileLow: await pixelDiff(diffPage, 'test-results/screenshots/bloom-mobile-low.png', 'test-results/screenshots/ao-mobile-low.png'),
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));

  for (const key of ['desktopLow', 'desktopHigh', 'mobileLow']) {
    assert.equal(report[key].errors.length, 0, `${key} errors: ${report[key].errors.join('\n')}`);
    const diff = report.visualDiff[key];
    assert.equal(diff.error, undefined, `${key} diff error: ${diff.error}`);
    // "Heavy difference" bar: a substantial share of the frame must visibly change
    // and the scene should read darker/grounded from cast shadows + AO.
    assert.ok(diff.changedPixelsPercent >= 12, `${key}: expected heavy visible change, got ${diff.changedPixelsPercent}% changed pixels`);
    assert.ok(diff.meanAbsLuminanceDiff >= 4, `${key}: expected mean luminance shift >= 4, got ${diff.meanAbsLuminanceDiff}`);
  }
  await fs.writeFile('test-results/ao-verification.json', JSON.stringify(report, null, 2));
  console.log('AO_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
