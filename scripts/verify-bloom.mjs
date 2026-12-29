import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const VIEWPORT_DESKTOP = { width: 1024, height: 640 };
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
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript((save) => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify(save));
  }, SAVE(quality));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 180000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 180000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 180000 });
  await page.waitForTimeout(2200);
  return { page, errors };
}

async function snapshot(page) {
  return page.evaluate(() => {
    const state = window.__island.getState();
    return {
      mode: state.mode,
      activity: state.activity,
      final: state.finale,
      drawCalls: state.drawCalls,
      triangles: state.triangles,
      render: state.render,
      postfx: state.postfx,
      fps: state.fps,
    };
  });
}

try {
  // Desktop low quality (default mobile-first setting)
  const desktopContext = await browser.newContext({ viewport: VIEWPORT_DESKTOP });
  const desktop = await boot(desktopContext, 'low');
  report.desktopLow = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/bloom-desktop-low.png', timeout: 180000 });
  console.log('DESKTOP_LOW', JSON.stringify(report.desktopLow));
  assert.ok(report.desktopLow.state.postfx?.bloom?.enabled, 'bloom pass must be active on low quality');
  assert.equal(report.desktopLow.state.postfx.bloom.strength, 0.42);
  assert.ok(report.desktopLow.state.render.totalCalls > report.desktopLow.state.render.calls, 'bloom passes must add draw calls');

  // Switch to high quality (desktop default in Settings -> A little more magic)
  await desktop.page.locator('#settings-button').click();
  await desktop.page.locator('#graphics-quality').selectOption('high');
  await desktop.page.locator('#settings-dialog').evaluate((dialog) => dialog.close());
  await desktop.page.waitForTimeout(2400);
  report.desktopHigh = { state: await snapshot(desktop.page), errors: desktop.errors };
  await desktop.page.screenshot({ path: 'test-results/screenshots/bloom-desktop-high.png', timeout: 180000 });
  console.log('DESKTOP_HIGH', JSON.stringify(report.desktopHigh));
  assert.equal(report.desktopHigh.state.postfx.quality, 'high');
  assert.equal(report.desktopHigh.state.postfx.bloom.strength, 0.82);
  await desktopContext.close();

  // Mobile touch viewport, low quality
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  });
  const mobile = await boot(mobileContext, 'low');
  report.mobileLow = { state: await snapshot(mobile.page), errors: mobile.errors };
  await mobile.page.screenshot({ path: 'test-results/screenshots/bloom-mobile-low.png', timeout: 180000 });
  console.log('MOBILE_LOW', JSON.stringify(report.mobileLow));
  assert.ok(report.mobileLow.state.postfx?.bloom?.enabled, 'bloom must be active on mobile low quality');
  await mobileContext.close();

  // Midnight preview: fireworks + hearts + bright windows under bloom
  const finalContext = await browser.newContext({ viewport: { width: 900, height: 560 } });
  const finale = await boot(finalContext, 'low');
  await finale.page.locator('#settings-button').click();
  await finale.page.locator('#midnight-preview').click();
  await finale.page.waitForFunction(() => window.__island?.getState()?.finale === true, null, { timeout: 120000 });
  await finale.page.waitForTimeout(4200);
  report.midnight = { state: await snapshot(finale.page), errors: finale.errors };
  await finale.page.screenshot({ path: 'test-results/screenshots/bloom-midnight.png', timeout: 180000 });
  console.log('MIDNIGHT', JSON.stringify(report.midnight));
  assert.equal(report.midnight.state.final, true);
  await finalContext.close();

  for (const key of ['desktopLow', 'desktopHigh', 'mobileLow', 'midnight']) {
    assert.equal(report[key].errors.length, 0, `${key} errors: ${report[key].errors.join('\n')}`);
  }
  await fs.writeFile('test-results/bloom-verification.json', JSON.stringify(report, null, 2));
  console.log('BLOOM_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
