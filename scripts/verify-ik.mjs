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
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam' && Boolean(window.__islandDebug?.ik), null, { timeout: 240000 });
  await page.waitForFunction(() => document.querySelector('#boot-screen')?.hidden === true && document.querySelector('#hud')?.hidden === false, null, { timeout: 240000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return { page, errors };
}

async function waitFrames(page, n = 3) {
  const start = await page.evaluate(() => window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1);
  await page.waitForFunction((target) => (window.__islandDebug?.engine?.renderer?.info?.render?.frame ?? -1) >= target, start + n, { timeout: 240000, polling: 200 });
  await page.waitForTimeout(500);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const s = window.__island.getState();
    return { mode: s.mode, ik: s.ik, character: s.character, render: s.render, position: s.position };
  });
}

async function pixelDiff(page, pathA, pathB, region = null) {
  const a = `data:image/png;base64,${(await fs.readFile(pathA)).toString('base64')}`;
  const b = `data:image/png;base64,${(await fs.readFile(pathB)).toString('base64')}`;
  return page.evaluate(async ({ a, b, region }) => {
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
    const x0 = region ? Math.max(0, Math.floor(region.x0 * w)) : 0;
    const x1 = region ? Math.min(w, Math.ceil(region.x1 * w)) : w;
    const y0 = region ? Math.max(0, Math.floor(region.y0 * h)) : 0;
    const y1 = region ? Math.min(h, Math.ceil(region.y1 * h)) : h;
    let sum = 0, changed = 0, pixels = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * w + x) * 4;
        const la = 0.2126 * dataA[i] + 0.7152 * dataA[i + 1] + 0.0722 * dataA[i + 2];
        const lb = 0.2126 * dataB[i] + 0.7152 * dataB[i + 1] + 0.0722 * dataB[i + 2];
        const d = Math.abs(la - lb);
        sum += d;
        if (d > 8) changed += 1;
        pixels += 1;
      }
    }
    return {
      width: w, height: h,
      region: region ?? 'full',
      meanAbsLuminanceDiff: +(sum / pixels).toFixed(2),
      changedPixelsPercent: +(changed / pixels * 100).toFixed(1),
      pixels,
    };
  }, { a, b, region });
}

try {
  // --- Desktop low at spawn: IK off vs on ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  // Software-rendered frames are slow, so wait for the look-at weight to settle.
  await desktop.page.waitForFunction(() => {
    const ik = window.__island?.getState()?.ik;
    if (!ik) return false;
    return ik.actors.girl.lookAt >= 0.9 && ik.actors.boy.lookAt >= 0.9
      && ik.actors.girl.lift > 0.03 && ik.actors.boy.lift > 0.03;
  }, null, { timeout: 240000, polling: 300 });
  await waitFrames(desktop.page, 2);
  report.desktopLowOn = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-on.png', timeout: 240000 });
  console.log('DESKTOP_LOW_ON', JSON.stringify(report.desktopLowOn.state.ik));
  assert.equal(report.desktopLowOn.errors.length, 0, desktop.errors.join('\n'));
  const onIk = report.desktopLowOn.state.ik;
  assert.equal(onIk?.enabled, true);
  for (const id of ['girl', 'boy']) {
    assert.equal(onIk.actors[id].legs, 2, `${id} leg chains`);
    assert.equal(onIk.actors[id].hasLookBones, true, `${id} head/neck bones`);
    assert.ok(onIk.actors[id].clearance >= 0.05 && onIk.actors[id].clearance <= 0.16, `${id} ankle clearance ${onIk.actors[id].clearance}`);
    assert.ok(onIk.actors[id].lift >= 0.03, `${id} feet must be lifted out of the approach road (got ${onIk.actors[id].lift})`);
    assert.ok(onIk.actors[id].feetCorrected >= 1, `${id} planted foot corrected (got ${onIk.actors[id].feetCorrected})`);
    assert.ok(onIk.actors[id].lookAt >= 0.6, `${id} should be looking at the partner (got ${onIk.actors[id].lookAt})`);
  }

  await desktop.page.evaluate(() => window.__islandDebug.setIK(false));
  await desktop.page.waitForFunction(() => {
    const ik = window.__island?.getState()?.ik;
    return ik && ik.enabled === false && ik.actors.girl.lift === 0 && ik.actors.boy.lookAt === 0;
  }, null, { timeout: 240000, polling: 300 });
  await waitFrames(desktop.page, 2);
  report.desktopLowOff = { state: await snapshot(desktop.page) };
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-off.png', timeout: 240000 });
  console.log('DESKTOP_LOW_OFF', JSON.stringify(report.desktopLowOff.state.ik));
  assert.equal(report.desktopLowOff.state.ik?.enabled, false);
  assert.equal(report.desktopLowOff.state.ik.actors.girl.lift, 0);
  assert.equal(report.desktopLowOff.state.ik.actors.girl.lookAt, 0);

  report.visualDiff = {
    spawnOnVsOff: await pixelDiff(desktop.page, 'test-results/screenshots/ik-off.png', 'test-results/screenshots/ik-on.png'),
    spawnCharacterCrop: await pixelDiff(desktop.page, 'test-results/screenshots/ik-off.png', 'test-results/screenshots/ik-on.png', { x0: 0.36, x1: 0.62, y0: 0.32, y1: 0.92 }),
  };
  console.log('DIFF_SPAWN', JSON.stringify(report.visualDiff.spawnOnVsOff), JSON.stringify(report.visualDiff.spawnCharacterCrop));

  // Turn IK back on and let the look-at weight settle again before the close-up.
  await desktop.page.evaluate(() => window.__islandDebug.setIK(true));

  // --- Zoomed close-up: same camera, IK off vs on ---
  await desktop.page.evaluate(() => { const g = window.__islandDebug; g.cameraDistance = 3.4; g.cameraPitch = 0.05; });
  await desktop.page.waitForFunction(() => {
    const ik = window.__island?.getState()?.ik;
    return ik && ik.actors.girl.lookAt >= 0.9 && ik.actors.boy.lookAt >= 0.9;
  }, null, { timeout: 240000, polling: 300 });
  await waitFrames(desktop.page, 2);
  report.desktopLowOn.state = await snapshot(desktop.page);
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-close-on.png', timeout: 240000 });
  await desktop.page.evaluate(() => window.__islandDebug.setIK(false));
  await desktop.page.waitForFunction(() => window.__island?.getState()?.ik?.enabled === false, null, { timeout: 240000, polling: 200 });
  await waitFrames(desktop.page, 2);
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-close-off.png', timeout: 240000 });
  await desktop.page.evaluate(() => window.__islandDebug.setIK(true));
  await waitFrames(desktop.page, 2);
  report.visualDiff.closeUpOnVsOff = await pixelDiff(desktop.page, 'test-results/screenshots/ik-close-off.png', 'test-results/screenshots/ik-close-on.png');
  console.log('DIFF_CLOSE', JSON.stringify(report.visualDiff.closeUpOnVsOff));
  assert.equal(report.visualDiff.closeUpOnVsOff.error, undefined);

  // The zoomed character view must show a clearly visible IK change.
  assert.ok(report.visualDiff.closeUpOnVsOff.changedPixelsPercent >= 1.2,
    `expected a visible IK change at close range, got ${report.visualDiff.closeUpOnVsOff.changedPixelsPercent}%`);
  assert.ok(report.visualDiff.spawnOnVsOff.changedPixelsPercent >= 0.25,
    `expected the spawn view to change, got ${report.visualDiff.spawnOnVsOff.changedPixelsPercent}%`);

  // --- Dock scenario: feet must climb the 0.24 m deck instead of sinking into it ---
  await desktop.page.evaluate(() => {
    const g = window.__islandDebug;
    g.cameraDistance = 5.2; g.cameraPitch = 0.12; g.cameraYaw = 0;
    g.characters.player.holder.position.set(0.6, 0, 94);
    g.characters.companion.holder.position.set(1.9, 0, 95.2);
    g.characters.player.play('roam'); g.characters.companion.play('roam');
  });
  await waitFrames(desktop.page, 3);
  await desktop.page.waitForFunction(() => {
    const ik = window.__island?.getState()?.ik;
    return ik && ik.enabled === true && ik.actors.girl.lift >= 0.2 && ik.actors.girl.lookAt >= 0.8;
  }, null, { timeout: 240000, polling: 300 });
  await waitFrames(desktop.page, 2);
  report.dockOn = { state: await snapshot(desktop.page) };
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-dock-on.png', timeout: 240000 });
  console.log('DOCK_ON', JSON.stringify(report.dockOn.state.ik));
  assert.ok(report.dockOn.state.ik.actors.girl.lift >= 0.2, `dock deck should raise the feet (lift ${report.dockOn.state.ik.actors.girl.lift})`);
  await desktop.page.evaluate(() => window.__islandDebug.setIK(false));
  await desktop.page.waitForFunction(() => window.__island?.getState()?.ik?.enabled === false, null, { timeout: 240000, polling: 200 });
  await waitFrames(desktop.page, 2);
  await desktop.page.screenshot({ path: 'test-results/screenshots/ik-dock-off.png', timeout: 240000 });
  await desktop.page.evaluate(() => window.__islandDebug.setIK(true));
  await waitFrames(desktop.page, 2);
  report.visualDiff.dockOnVsOff = await pixelDiff(desktop.page, 'test-results/screenshots/ik-dock-off.png', 'test-results/screenshots/ik-dock-on.png');
  report.visualDiff.dockCharacterCrop = await pixelDiff(desktop.page, 'test-results/screenshots/ik-dock-off.png', 'test-results/screenshots/ik-dock-on.png', { x0: 0.38, x1: 0.58, y0: 0.36, y1: 0.66 });
  console.log('DIFF_DOCK', JSON.stringify(report.visualDiff.dockOnVsOff), JSON.stringify(report.visualDiff.dockCharacterCrop));
  assert.ok(report.visualDiff.dockOnVsOff.changedPixelsPercent >= 1.0,
    `expected a visible dock grounding change, got ${report.visualDiff.dockOnVsOff.changedPixelsPercent}%`);
  assert.ok(report.visualDiff.dockCharacterCrop.changedPixelsPercent >= 3,
    `expected the characters' feet on the dock deck to change, got ${report.visualDiff.dockCharacterCrop.changedPixelsPercent}% of the crop`);

  // --- Desktop high via Settings UI ---
  await desktop.page.locator('#settings-button').click();
  await desktop.page.locator('#graphics-quality').selectOption('high');
  await desktop.page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await desktop.page.waitForTimeout(1200);
  await waitFrames(desktop.page, 3);
  report.desktopHigh = { state: await snapshot(desktop.page), errors: desktop.errors };
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh.state.ik));
  assert.equal(report.desktopHigh.state.ik?.enabled, true);
  assert.equal(report.desktopHigh.state.ik.actors.boy.legs, 2);
  await desktopContext.close();

  // --- ?ik=off URL switch disables at boot ---
  const offContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const urlOff = await boot(offContext, 'low', '?ik=off');
  await waitFrames(urlOff.page, 2);
  report.urlOff = { state: await snapshot(urlOff.page), errors: urlOff.errors };
  console.log('URL_OFF', JSON.stringify(report.urlOff.state.ik));
  assert.equal(report.urlOff.errors.length, 0, urlOff.errors.join('\n'));
  assert.equal(report.urlOff.state.ik?.enabled, false, '?ik=off must disable IK at boot');
  await offContext.close();

  // --- Mobile touch viewport, low ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  await mobile.page.waitForFunction(() => {
    const ik = window.__island?.getState()?.ik;
    return ik && ik.actors.girl.lookAt >= 0.8 && ik.actors.boy.lookAt >= 0.8
      && ik.actors.girl.lift > 0.03 && ik.actors.boy.lift > 0.03;
  }, null, { timeout: 240000, polling: 300 });
  await waitFrames(mobile.page, 2);
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/ik-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow.state.ik));
  assert.equal(report.mobileLow.errors.length, 0, mobile.errors.join('\n'));
  assert.equal(report.mobileLow.state.ik?.enabled, true);
  for (const id of ['girl', 'boy']) {
    assert.equal(report.mobileLow.state.ik.actors[id].legs, 2);
    assert.ok(report.mobileLow.state.ik.actors[id].lift >= 0.03, `${id} mobile lift ${report.mobileLow.state.ik.actors[id].lift}`);
    assert.ok(report.mobileLow.state.ik.actors[id].lookAt >= 0.6, `${id} mobile look-at ${report.mobileLow.state.ik.actors[id].lookAt}`);
  }
  await mobileContext.close();

  await fs.writeFile('test-results/ik-verification.json', JSON.stringify(report, null, 2));
  console.log('IK_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
