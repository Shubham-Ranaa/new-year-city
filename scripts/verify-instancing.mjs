import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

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
      settings: { language: 'en', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'high', muted: true, reducedMotion: true },
    }));
  });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#start-button')?.disabled === false, null, { timeout: 90000 });
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 90000 });
  await page.waitForFunction(() => (window.__island?.getState()?.fps ?? 0) > 0, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const high = await page.evaluate(() => window.__island.getState());
  await page.screenshot({ path: 'test-results/screenshots/instancing-high-quality.png' });
  console.log('HIGH_STATE', JSON.stringify({ drawCalls: high.drawCalls, triangles: high.triangles, instancing: high.instancing, render: high.render }, null, 2));

  const travel = async (spot, activity, promptLabel) => {
    await page.locator(`[data-travel="${spot}"]:visible`).first().click();
    // Wait for the quick-travel fader to finish; the previous location's prompt
    // stays in the DOM behind the overlay until the next roam frame.
    await page.waitForFunction(() => document.querySelector('#travel-overlay')?.hidden === true, null, { timeout: 90000 });
    await page.waitForFunction((label) => {
      const prompt = document.querySelector('#interact-prompt');
      return prompt && !prompt.hidden && document.querySelector('#interact-label')?.textContent === label;
    }, promptLabel, { timeout: 90000 });
    await page.getByTestId('interact').click();
    await page.waitForFunction((kind) => window.__island?.getState()?.activity === kind, activity, { timeout: 90000 });
  };

  await travel('boat', 'boat', 'Board our boat');
  await page.keyboard.down('w');
  await page.waitForTimeout(1800);
  await page.keyboard.up('w');
  await page.screenshot({ path: 'test-results/screenshots/instancing-boat.png' });
  const boatState = await page.evaluate(() => window.__island.getState());
  console.log('BOAT_STATE', JSON.stringify({ activity: boatState.activity, render: boatState.render, rig: boatState.rig.girl?.position }));
  await page.getByTestId('activity-primary').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 90000 });

  await travel('balloon', 'balloon', 'Board our balloon');
  await page.keyboard.down('r');
  await page.waitForFunction(() => (window.__island?.getState()?.balloon?.altitude ?? 0) > 13, null, { timeout: 30000 });
  await page.keyboard.up('r');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screenshots/instancing-balloon.png' });
  const balloonState = await page.evaluate(() => window.__island.getState());
  console.log('BALLOON_STATE', JSON.stringify({ activity: balloonState.activity, balloon: balloonState.balloon, render: balloonState.render }));
  await page.getByTestId('activity-primary').click();
  await page.waitForFunction(() => window.__island?.getState()?.mode === 'roam', null, { timeout: 90000 });

  assert.equal(errors.length, 0, `page errors: ${errors.join('\n')}`);
  assert.ok(high.instancing.batches > 0 && high.instancing.instances > 0, 'instanced batches must be present');
  assert.ok(boatState.activity === 'boat' && balloonState.activity === 'balloon', 'rides must still enter');
  await fs.writeFile('test-results/instancing-verification.json', JSON.stringify({ high, boat: boatState.render, balloon: balloonState.render, errors }, null, 2));
  console.log('INSTANCING_VERIFICATION_PASSED');
} finally {
  await browser.close();
}
