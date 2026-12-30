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
  await page.waitForFunction(() => document.querySelector('#boot-screen')?.hidden === true && document.querySelector('#hud')?.hidden === false, null, { timeout: 240000 });
  await page.waitForTimeout(1800);
  return { page, errors };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const state = window.__island.getState();
    return {
      mode: state.mode,
      particles: state.particles,
      render: state.render,
      fps: state.fps,
      camera: state.camera,
    };
  });
}

async function waitFrames(page, n = 3) {
  const start = await page.evaluate(() => window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1);
  await page.waitForFunction((target) => (window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1) >= target, start + n, { timeout: 240000, polling: 200 });
  await page.waitForTimeout(500);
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
      if (d > 8) changed += 1;
      if (lb > la + 6) brighter += 1;
      pixels += 1;
    }
    return {
      width: w, height: h,
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      meanLuminanceBefore: +(lumA / pixels).toFixed(2),
      meanLuminanceAfter: +(lumB / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      brighterPixelsPercent: +(brighter / pixels * 100).toFixed(1),
    };
  }, { a, b });
}

try {
  // --- Desktop low ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  const page = desktop.page;
  report.desktopLow = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/particles-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow.state.particles));
  assert.equal(report.desktopLow.errors.length, 0, desktop.errors.join('\n'));
  assert.equal(report.desktopLow.state.particles?.mode, 'ambient+bursts');
  assert.equal(report.desktopLow.state.particles?.layers, 4);
  assert.equal(report.desktopLow.state.particles?.fireflies, 110);
  assert.equal(report.desktopLow.state.particles?.petals, 72);
  assert.equal(report.desktopLow.state.particles?.motes, 110);

  // Same-run, same-camera A/B: hide the particle layers for a few frames, capture,
  // then restore them and capture again so blink/petal phases match exactly.
  const setParticleLayers = (visible) => page.evaluate((v) => {
    const scene = window.__islandDebug.engine.scene;
    for (const child of scene.children) if (child.name?.startsWith('particles-')) child.visible = v;
  }, visible);
  await setParticleLayers(false);
  await waitFrames(page, 3);
  await page.screenshot({ path: 'test-results/screenshots/particles-off.png', timeout: 240000 });
  await setParticleLayers(true);
  await waitFrames(page, 3);
  await page.screenshot({ path: 'test-results/screenshots/particles-desktop-low.png', timeout: 240000 });

  // Trigger a live reaction -> 3D burst at the character's head.
  const burstState = await page.evaluate(() => {
    const game = window.__islandDebug;
    const exchange = game.react('heart');
    const afterReact = game.particles.diagnostics();
    return { exchange: Boolean(exchange), bursts: afterReact.bursts, mode: afterReact.mode };
  });
  console.log('REACTION_BURST', JSON.stringify(burstState));
  assert.equal(burstState.exchange, true, 'reaction exchange must start');
  assert.ok(burstState.bursts >= 10, `expected burst particles after react('heart'), got ${burstState.bursts}`);
  await waitFrames(page, 2);
  await page.screenshot({ path: 'test-results/screenshots/particles-reaction-burst.png', timeout: 240000 });

  // --- Desktop high via Settings UI ---
  await page.locator('#settings-button').click();
  await page.locator('#graphics-quality').selectOption('high');
  await page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await page.waitForTimeout(1400);
  await waitFrames(page, 2);
  report.desktopHigh = { state: await snapshot(page), errors: desktop.errors };
  await page.screenshot({ path: 'test-results/screenshots/particles-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh.state.particles));
  assert.equal(report.desktopHigh.state.particles?.quality, 'high');
  assert.equal(report.desktopHigh.state.particles?.fireflies, 190);
  assert.equal(report.desktopHigh.state.particles?.petals, 130);
  await desktopContext.close();

  // --- Mobile touch viewport, low ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/particles-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow.state.particles));
  assert.equal(report.mobileLow.errors.length, 0, mobile.errors.join('\n'));
  assert.equal(report.mobileLow.state.particles?.fireflies, 110);
  await mobileContext.close();

  // --- A/B control: same build & viewport with ?particles=off ---
  const offContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const off = await boot(offContext, 'low', '?particles=off');
  report.offLow = { state: await snapshot(off.page), errors: off.errors };
  await off.page.screenshot({ path: 'test-results/screenshots/particles-off.png', timeout: 240000 });
  console.log('OFF_LOW', JSON.stringify(report.offLow.state.particles));
  assert.equal(report.offLow.state.particles?.mode, 'off');
  assert.equal(report.offLow.state.particles?.layers, 0);
  await offContext.close();

  // --- Visual diff: same camera/settings, particles off vs on (same run) ---
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    offVsOnDesktopLow: await pixelDiff(diffPage, 'test-results/screenshots/particles-off.png', 'test-results/screenshots/particles-desktop-low.png'),
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));
  assert.equal(report.visualDiff.offVsOnDesktopLow?.error, undefined, 'off vs on diff must be computable');
  assert.ok(report.visualDiff.offVsOnDesktopLow.changedPixelsPercent >= 1.0, `expected visible particles, got ${report.visualDiff.offVsOnDesktopLow.changedPixelsPercent}% changed pixels`);
  assert.ok(report.visualDiff.offVsOnDesktopLow.brighterPixelsPercent >= 1.0, `expected glowing particles, got ${report.visualDiff.offVsOnDesktopLow.brighterPixelsPercent}% brighter pixels`);
  await fs.writeFile('test-results/particles-verification.json', JSON.stringify(report, null, 2));
  console.log('PARTICLES_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
