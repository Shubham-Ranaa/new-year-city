import { test, expect } from '@playwright/test';

const gameState = (page) => page.evaluate(() => window.__island?.getState());
const flight = (page) => page.evaluate(() => window.__island?.getState().balloon);

async function bootBalloon(page, language = 'en') {
  await page.addInitScript((lang) => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify({
      version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
      position: { x: 0, y: 0, z: 38 },
      settings: { language: lang, music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: true },
    }));
  }, language);
  await page.goto('/');
  await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90000 });
  await page.getByTestId('start').click();
  await expect.poll(async () => (await gameState(page))?.mode, { timeout: 60000 }).toBe('roam');
  await page.locator('[data-travel="balloon"]:visible').first().click();
  await expect(page.getByTestId('interact')).toBeVisible({ timeout: 45000 });
  await page.getByTestId('interact').click();
  await expect.poll(async () => (await gameState(page))?.activity, { timeout: 45000 }).toBe('balloon');
  await expect(page.locator('#balloon-controls')).toBeVisible({ timeout: 10000 });
}

async function assertGrounded(page) {
  const before = await flight(page);
  expect(before.altitude).toBe(0);
  expect(before.x).toBeCloseTo(-34, 5);
  expect(before.z).toBeCloseTo(16, 5);
  await page.waitForTimeout(900);
  const after = await flight(page);
  expect(after.altitude).toBe(0);
  expect(after.x).toBeCloseTo(before.x, 5);
  expect(after.z).toBeCloseTo(before.z, 5);
}

async function assertStops(page) {
  await page.waitForTimeout(250);
  const stopped = await flight(page);
  await page.waitForTimeout(700);
  const later = await flight(page);
  expect(Math.abs(later.altitude - stopped.altitude)).toBeLessThan(0.02);
  expect(Math.abs(later.x - stopped.x)).toBeLessThan(0.02);
  expect(Math.abs(later.z - stopped.z)).toBeLessThan(0.02);
}

test.describe('desktop balloon controls', () => {
  test('keyboard and mouse move all six ways; no auto-launch', async ({ page }) => {
    test.setTimeout(300000);
    await page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await bootBalloon(page);
    for (const id of ['balloon-forward', 'balloon-back', 'balloon-left', 'balloon-right', 'activity-up', 'activity-down']) {
      await expect(page.locator(`#${id}`)).toBeVisible();
    }
    await expect(page.locator('#balloon-forward')).toHaveAttribute('aria-label', /Forward \(W \/ ↑\)/);
    await assertGrounded(page);

    // Rise with R, release, and verify the balloon holds altitude.
    await page.keyboard.down('r');
    await expect.poll(async () => (await flight(page)).altitude, { timeout: 20000 }).toBeGreaterThan(0.8);
    await page.keyboard.up('r');
    await assertStops(page);
    const risen = (await flight(page)).altitude;

    // Down with Q.
    await page.keyboard.down('q');
    await expect.poll(async () => (await flight(page)).altitude, { timeout: 20000 }).toBeLessThan(risen - 0.4);
    await page.keyboard.up('q');
    await assertStops(page);

    // Fly forward, back, left and right with W/A/S/D.
    const moveWithKey = async (key, predicate) => {
      const before = await flight(page);
      await page.keyboard.down(key);
      await expect.poll(async () => { const current = await flight(page); return predicate(current, before); }, { timeout: 20000 }).toBe(true);
      await page.keyboard.up(key);
      await assertStops(page);
    };
    await moveWithKey('w', (now, before) => now.x < before.x - 0.25 && now.z < before.z - 0.25 && Math.abs(now.altitude - before.altitude) < 0.01);
    await moveWithKey('s', (now, before) => now.x > before.x + 0.25 && now.z > before.z + 0.25);
    await moveWithKey('a', (now, before) => now.x < before.x - 0.25 && now.z > before.z + 0.25);
    await moveWithKey('d', (now, before) => now.x > before.x + 0.25 && now.z < before.z - 0.25);

    // Hold an on-screen button with the mouse on desktop as well.
    const beforeMouse = await flight(page);
    await page.locator('#balloon-right').click({ delay: 650 });
    await expect.poll(async () => { const now = await flight(page); return now.x > beforeMouse.x + 0.25 && now.z < beforeMouse.z - 0.25; }, { timeout: 20000 }).toBe(true);
    await assertStops(page);

    // Rise into the sky and capture visual evidence with the control pad visible.
    await page.keyboard.down('r');
    await expect.poll(async () => (await flight(page)).altitude, { timeout: 20000 }).toBeGreaterThan(2.2);
    await page.keyboard.up('r');
    await assertStops(page);
    await page.screenshot({ path: 'test-results/screenshots/balloon-desktop-controls.png' });

    await page.getByTestId('activity-primary').click();
    await expect.poll(async () => (await gameState(page))?.mode, { timeout: 60000 }).toBe('roam');
    await expect(page.locator('#balloon-controls')).toBeHidden();
    expect(await gameState(page)).toMatchObject({ activity: null, mode: 'roam' });
    expect(errors).toEqual([]);
    test.info().annotations.push({ type: 'platform', description: 'Desktop Chromium software-rendering verification of keyboard and mouse holds; not a hardware FPS claim.' });
  });
});

test.describe('mobile balloon controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('six touch controls fit and move the balloon; tap nudges too', async ({ page }) => {
    test.setTimeout(360000);
    await page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await bootBalloon(page, 'hi');
    const ids = ['balloon-forward', 'balloon-back', 'balloon-left', 'balloon-right', 'activity-up', 'activity-down'];
    for (const id of ids) {
      const button = page.locator(`#${id}`);
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box, `${id} should have a visible touch target`).not.toBeNull();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(42);
    }
    await expect(page.locator('#balloon-forward [data-flight-label]')).toHaveText('Aage');
    await expect(page.locator('#balloon-back [data-flight-label]')).toHaveText('Peeche');
    await expect(page.locator('#activity-up [data-flight-label]')).toHaveText('Upar');
    await expect(page.locator('#activity-down [data-flight-label]')).toHaveText('Neeche');
    await expect(page.locator('#activity-detail')).toContainText('buttons dabakar hold karo');
    await assertGrounded(page);

    const touchHold = async (id, predicate) => {
      const button = page.locator(`#${id}`);
      await button.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, buttons: 1 });
      const started = Date.now();
      await expect.poll(async () => { const current = await flight(page); return predicate(current); }, { timeout: 20000 }).toBe(true);
      await page.waitForTimeout(Math.max(0, 300 - (Date.now() - started)));
      await button.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true });
      await assertStops(page);
    };

    await touchHold('activity-up', (now) => now.altitude > 1.0);
    const beforeDown = (await flight(page)).altitude;
    expect(beforeDown).toBeGreaterThan(1.0);
    await touchHold('activity-down', (now) => now.altitude < beforeDown - 0.4);

    let before = await flight(page);
    await touchHold('balloon-forward', (now) => now.x < before.x - 0.25 && now.z < before.z - 0.25);
    before = await flight(page);
    await touchHold('balloon-back', (now) => now.x > before.x + 0.25 && now.z > before.z + 0.25);
    before = await flight(page);
    await touchHold('balloon-left', (now) => now.x < before.x - 0.25 && now.z > before.z + 0.25);
    before = await flight(page);
    await touchHold('balloon-right', (now) => now.x > before.x + 0.25 && now.z < before.z - 0.25);

    // A quick tap should still give one small, clean step rather than feeling dead.
    const beforeTap = await flight(page);
    await page.locator('#balloon-forward').tap();
    await expect.poll(async () => { const now = await flight(page); return now.x < beforeTap.x - 0.1 && now.z < beforeTap.z - 0.1; }, { timeout: 20000 }).toBe(true);

    await touchHold('activity-up', (now) => now.altitude > 2.2);
    await page.screenshot({ path: 'test-results/screenshots/balloon-mobile-controls.png' });

    await page.getByTestId('activity-primary').click();
    await expect.poll(async () => (await gameState(page))?.mode, { timeout: 60000 }).toBe('roam');
    await expect(page.locator('#balloon-controls')).toBeHidden();
    expect(await gameState(page)).toMatchObject({ activity: null, mode: 'roam' });
    expect(errors).toEqual([]);
    test.info().annotations.push({ type: 'platform', description: 'Chromium 390x844 touch emulation; not a physical-device performance measurement.' });
  });
});
