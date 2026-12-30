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

async function boot(context, quality) {
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript((save) => { localStorage.setItem('our-new-year-island:v1', JSON.stringify(save)); }, SAVE(quality));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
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

async function snapshot(page) {
  return page.evaluate(() => {
    const s = window.__island.getState();
    const scene = window.__islandDebug.engine.scene;
    const trees = scene.getObjectByName('fractal-trees');
    const branches = trees ? trees.children.filter((c) => c.name.startsWith('tree-branches')) : [];
    const leaves = trees ? trees.children.filter((c) => c.name.startsWith('tree-leaves')) : [];
    const leafMaterial = leaves[0]?.material;
    return {
      mode: s.mode,
      treeStats: s.trees,
      instancingTrees: s.instancing?.trees ?? null,
      meshes: { branches: branches.length, leaves: leaves.length },
      leafMask: leafMaterial ? {
        alphaTest: leafMaterial.alphaTest,
        hasMap: Boolean(leafMaterial.map),
        doubleSided: leafMaterial.side === 2,
        depthMask: Boolean(leafMaterial.customDepthMaterial?.map),
        depthAlphaTest: leafMaterial.customDepthMaterial?.alphaTest,
      } : null,
      render: s.render,
      camera: s.camera,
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
  // --- Desktop low ---
  const desktopContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const desktop = await boot(desktopContext, 'low');
  await waitFrames(desktop.page, 3);
  report.desktopLow = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/trees-desktop-low.png', timeout: 240000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow.state.treeStats), JSON.stringify(report.desktopLow.state.meshes), JSON.stringify(report.desktopLow.state.leafMask), JSON.stringify(report.desktopLow.state.render));
  assert.equal(report.desktopLow.errors.length, 0, desktop.errors.join('\n'));
  assert.equal(report.desktopLow.state.treeStats?.variants, 4);
  assert.ok(report.desktopLow.state.treeStats?.trees > 40, `expected a full forest, got ${report.desktopLow.state.treeStats?.trees}`);
  assert.ok(report.desktopLow.state.treeStats?.leaves > 800, `expected instanced leaf cards, got ${report.desktopLow.state.treeStats?.leaves}`);
  assert.ok(report.desktopLow.state.treeStats?.leafTexture === true, 'leaf alpha texture must be generated in the browser');
  assert.equal(report.desktopLow.state.meshes?.branches, 4);
  assert.equal(report.desktopLow.state.meshes?.leaves, 4);
  assert.ok(report.desktopLow.state.leafMask?.alphaTest >= 0.3, 'leaf cards must use alpha masking');
  assert.equal(report.desktopLow.state.leafMask?.hasMap, true);
  assert.equal(report.desktopLow.state.leafMask?.doubleSided, true);
  assert.equal(report.desktopLow.state.leafMask?.depthMask, true, 'leaf shadows must use the alpha-masked depth material');

  // --- Desktop high via Settings UI ---
  await desktop.page.locator('#settings-button').click();
  await desktop.page.locator('#graphics-quality').selectOption('high');
  await desktop.page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await desktop.page.waitForTimeout(1400);
  await waitFrames(desktop.page, 3);
  report.desktopHigh = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/trees-desktop-high.png', timeout: 240000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh.state.treeStats), JSON.stringify(report.desktopHigh.state.render));
  assert.equal(report.desktopHigh.state.treeStats?.trees, report.desktopLow.state.treeStats?.trees);
  await desktopContext.close();

  // --- Mobile touch viewport, low ---
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await boot(mobileContext, 'low');
  await waitFrames(mobile.page, 3);
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/trees-mobile-low.png', timeout: 240000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow.state.treeStats));
  assert.equal(report.mobileLow.errors.length, 0, mobile.errors.join('\n'));
  assert.equal(report.mobileLow.state.treeStats?.variants, 4);
  await mobileContext.close();

  // --- Visual diff against the previous release (icosahedron crowns) ---
  const diffContext = await browser.newContext({ viewport: { width: 1024, height: 640 } });
  const diffPage = await diffContext.newPage();
  report.visualDiff = {
    previousVsFractalDesktopLow: await pixelDiff(diffPage, 'test-results/screenshots/grade-desktop-low.png', 'test-results/screenshots/trees-desktop-low.png').catch(() => null),
    previousVsFractalDesktopHigh: await pixelDiff(diffPage, 'test-results/screenshots/grade-desktop-high.png', 'test-results/screenshots/trees-desktop-high.png').catch(() => null),
  };
  await diffContext.close();
  console.log('VISUAL_DIFF', JSON.stringify(report.visualDiff, null, 2));
  assert.equal(report.visualDiff.previousVsFractalDesktopLow?.error, undefined, 'previous vs fractal diff must be computable');
  assert.ok(report.visualDiff.previousVsFractalDesktopLow.changedPixelsPercent >= 3, `expected visible tree change, got ${report.visualDiff.previousVsFractalDesktopLow.changedPixelsPercent}% changed pixels`);
  await fs.writeFile('test-results/trees-verification.json', JSON.stringify(report, null, 2));
  console.log('TREES_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
