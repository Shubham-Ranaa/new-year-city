import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const SAVE = (quality) => ({
  version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
  position: { x: 0, y: 0, z: 38 },
  settings: { language: 'en', music: 0, effects: 0, sensitivity: 0.9, joystickSize: 1, quality, muted: true, reducedMotion: true },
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
  await page.evaluate(() => document.querySelector('#start-button').click());
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam' && Boolean(window.__islandDebug?.engine?.renderer), null, { timeout: 240000 });
  await page.waitForFunction(() => document.querySelector('#boot-screen')?.hidden === true && document.querySelector('#hud')?.hidden === false, null, { timeout: 240000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return { page, errors };
}

async function waitFrames(page, n = 3) {
  const start = await page.evaluate(() => window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1);
  await page.waitForFunction((target) => (window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1) >= target, start + n, { timeout: 240000, polling: 200 });
  await page.waitForTimeout(450);
}

/** Force the night lerp straight to the current target (SwiftShader is too slow to wait it out). */
async function settleNight(page) {
  await page.evaluate(() => {
    const e = window.__islandDebug.engine;
    const target = window.__island.getState().nightfall?.target ?? 0.58;
    for (let i = 0; i < 3; i += 1) e.update(60, performance.now() / 1000, target, true);
  });
  await waitFrames(page, 2);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const s = window.__island.getState();
    return {
      mode: s.mode,
      nightfall: s.nightfall,
      grade: s.postfx?.grade,
      godrays: s.postfx?.godrays,
      atmosphere: s.atmosphere,
      passOrder: s.postfx?.passOrder,
      render: s.render,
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
    let sum = 0, changed = 0, brighter = 0, darker = 0, pixels = 0, lumA = 0, lumB = 0;
    for (let i = 0; i < dataA.length; i += 4) {
      const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
      const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
      const d = Math.abs(la - lb);
      sum += d; lumA += la; lumB += lb;
      if (d > 8) changed += 1;
      if (lb > la + 6) brighter += 1;
      if (lb < la - 6) darker += 1;
      pixels += 1;
    }
    return {
      width: w, height: h,
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      meanLuminanceBefore: +(lumA / pixels).toFixed(2),
      meanLuminanceAfter: +(lumB / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      brighterPixelsPercent: +(brighter / pixels * 100).toFixed(1),
      darkerPixelsPercent: +(darker / pixels * 100).toFixed(1),
    };
  }, { a, b });
}

try {
  // --- Desktop low: same-run grade off/on A/B ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  const page = desktop.page;
  await waitFrames(page, 3);
  await page.evaluate(() => window.__islandDebug.engine.setGrade(false));
  await waitFrames(page, 3);
  await page.screenshot({ path: 'test-results/screenshots/grade-off.png', timeout: 240000 });
  report.gradeOff = { state: await snapshot(page) };
  await page.evaluate(() => window.__islandDebug.engine.setGrade(true));
  await waitFrames(page, 3);
  report.desktopLow = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/grade-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow.state.grade), JSON.stringify(report.desktopLow.state.nightfall));
  assert.equal(report.desktopLow.errors.length, 0, desktop.errors.join('\n'));
  assert.equal(report.desktopLow.state.passOrder.join(','), 'render,ao,bloom,godrays,grade,output');
  assert.equal(report.desktopLow.state.grade?.enabled, true);
  assert.equal(report.gradeOff.state.grade?.enabled, false);
  assert.ok(report.desktopLow.state.nightfall, 'nightfall state must be exposed');
  assert.ok(['day', 'dawn', 'night', 'night-falls'].includes(report.desktopLow.state.nightfall.phase));

  // --- Desktop high via Settings UI ---
  await page.locator('#settings-button').click();
  await page.locator('#graphics-quality').selectOption('high');
  await page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await page.waitForTimeout(1400);
  await waitFrames(page, 3);
  report.desktopHigh = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/grade-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh.state.grade));
  assert.equal(report.desktopHigh.state.grade?.quality, 'high');
  assert.ok(report.desktopHigh.state.grade.saturation > report.desktopLow.state.grade.saturation);
  assert.ok(report.desktopHigh.state.grade.vignette > report.desktopLow.state.grade.vignette);
  await desktopContext.close();

  // --- Night falls: golden afternoon (0.32) vs deep night (0.95) ---
  const dayContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const day = await boot(dayContext, 'low', '?nightfall=0.32');
  await settleNight(day.page);
  report.day = { state: await snapshot(day.page), errors: day.errors };
  await day.page.screenshot({ path: 'test-results/screenshots/nightfall-afternoon.png', timeout: 240000 });
  console.log('DAY', JSON.stringify(report.day.state.nightfall), JSON.stringify(report.day.state.godrays));
  assert.equal(report.day.errors.length, 0, day.errors.join('\n'));
  assert.ok(Math.abs(report.day.state.nightfall.current - 0.32) < 0.05, `afternoon night should settle near 0.32, got ${report.day.state.nightfall.current}`);
  await dayContext.close();

  const nightContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const night = await boot(nightContext, 'low', '?nightfall=0.95');
  await settleNight(night.page);
  report.night = { state: await snapshot(night.page), errors: night.errors };
  await night.page.screenshot({ path: 'test-results/screenshots/nightfall-deep-night.png', timeout: 240000 });
  console.log('NIGHT', JSON.stringify(report.night.state.nightfall), JSON.stringify(report.night.state.godrays));
  assert.equal(report.night.errors.length, 0, night.errors.join('\n'));
  assert.ok(Math.abs(report.night.state.nightfall.current - 0.95) < 0.05, `deep night should settle near 0.95, got ${report.night.state.nightfall.current}`);
  assert.ok(Math.abs(report.night.state.grade?.night - 0.95) < 0.05, 'grade pass must receive the night uniform');
  assert.ok(report.night.state.godrays.strength < report.day.state.godrays.strength, 'god rays should soften toward midnight');
  await nightContext.close();

  // --- Mobile touch viewport, low ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  await waitFrames(mobile.page, 3);
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/grade-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow.state.grade));
  assert.equal(report.mobileLow.errors.length, 0, mobile.errors.join('\n'));
  assert.equal(report.mobileLow.state.grade?.enabled, true);
  await mobileContext.close();

  // --- Visual diffs: grade off vs on, day vs deep night ---
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    gradeOffVsOn: await pixelDiff(diffPage, 'test-results/screenshots/grade-off.png', 'test-results/screenshots/grade-desktop-low.png'),
    afternoonVsDeepNight: await pixelDiff(diffPage, 'test-results/screenshots/nightfall-afternoon.png', 'test-results/screenshots/nightfall-deep-night.png'),
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));
  assert.equal(report.visualDiff.gradeOffVsOn?.error, undefined, 'grade diff must be computable');
  assert.ok(report.visualDiff.gradeOffVsOn.changedPixelsPercent >= 8, `expected visible grade change, got ${report.visualDiff.gradeOffVsOn.changedPixelsPercent}% changed pixels`);
  assert.equal(report.visualDiff.afternoonVsDeepNight?.error, undefined, 'nightfall diff must be computable');
  assert.ok(report.visualDiff.afternoonVsDeepNight.darkerPixelsPercent >= 25, `expected deep night to darken the frame, got ${report.visualDiff.afternoonVsDeepNight.darkerPixelsPercent}% darker pixels`);
  await fs.writeFile('test-results/grade-verification.json', JSON.stringify(report, null, 2));
  console.log('GRADE_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
