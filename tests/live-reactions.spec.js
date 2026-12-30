import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

const out = 'test-results/screenshots';
const state = (page) => page.evaluate(() => window.__island?.getState());

async function layout(page) {
  return page.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      dock: rect('#reaction-dock'),
      brand: rect('.brand-chip'),
      actions: rect('.header-actions'),
      map: rect('#mini-map'),
      joystick: rect('#joystick'),
      actionsRight: rect('.action-buttons'),
      buttons: [...document.querySelectorAll('.reaction-button')].map((button) => {
        const box = button.getBoundingClientRect();
        return { id: button.dataset.reaction, x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
      }),
    };
  });
}

const overlaps = (a, b) => a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;

function expectLandscapeLayout(info) {
  expect(info.dock, 'reaction dock visible').toBeTruthy();
  expect(info.dock.width).toBeGreaterThan(180);
  expect(info.dock.x).toBeGreaterThanOrEqual(0);
  expect(info.dock.right).toBeLessThanOrEqual(info.viewport.width);
  expect(info.dock.y).toBeGreaterThanOrEqual(0);
  expect(info.dock.bottom).toBeLessThanOrEqual(info.viewport.height);
  expect(info.buttons).toHaveLength(4);
  for (const button of info.buttons) {
    expect(button.width, `${button.id} touch target width`).toBeGreaterThanOrEqual(44);
    expect(button.height, `${button.id} touch target height`).toBeGreaterThanOrEqual(44);
    expect(button.x).toBeGreaterThanOrEqual(info.dock.x - 1);
    expect(button.right).toBeLessThanOrEqual(info.dock.right + 1);
    expect(button.y).toBeGreaterThanOrEqual(info.dock.y - 1);
    expect(button.bottom).toBeLessThanOrEqual(info.dock.bottom + 1);
  }
  for (const [name, other] of [['brand', info.brand], ['header actions', info.actions], ['minimap', info.map], ['joystick', info.joystick], ['action buttons', info.actionsRight]]) {
    expect(overlaps(info.dock, other), `reaction dock must not overlap ${name}`).toBe(false);
  }
}

test.describe('live reactions on mobile landscape', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  test('both people exchange live reactions, mobile landscape first', async ({ page }) => {
  test.setTimeout(240000);
  await fs.mkdir(out, { recursive: true });
  await page.addInitScript(() => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify({
      version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
      position: { x: 0, y: 0, z: 38 },
      settings: { language: 'hi', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: false },
    }));
    // Each reaction phase shows its line for well under a second, which slow software WebGL can skip over:
    // remember every line the live status ever showed so the test can assert the whole exchange.
    window.__reactionStatusLog = [];
    window.__reactionFloatLog = [];
    document.addEventListener('DOMContentLoaded', () => {
      const node = document.getElementById('reaction-status');
      if (node) {
        const record = () => {
          const value = node.textContent || '';
          if (value && window.__reactionStatusLog.at(-1) !== value) window.__reactionStatusLog.push(value);
        };
        new MutationObserver(record).observe(node, { childList: true, characterData: true, subtree: true });
        record();
      }
      const layer = document.getElementById('reaction-layer');
      if (layer) {
        new MutationObserver((records) => {
          for (const record of records) for (const added of record.addedNodes) {
            if (added.nodeType === 1 && added.dataset?.reaction) window.__reactionFloatLog.push(`${added.dataset.actor}:${added.dataset.reaction}:${added.dataset.role}`);
          }
        }).observe(layer, { childList: true });
      }
    });
  });
  const statusLog = (page) => page.evaluate(() => window.__reactionStatusLog ?? []);
  const floatLog = (page) => page.evaluate(() => window.__reactionFloatLog ?? []);
  const expectSaid = async (page, line) => expect.poll(async () => (await statusLog(page)).some((value) => value.includes(line)), { timeout: 30000 }).toBe(true);
  const expectFloat = async (page, entry) => expect.poll(async () => (await floatLog(page)).includes(entry), { timeout: 30000 }).toBe(true);
  const errors = [];
  page.on('pageerror', (error) => { errors.push(error.message); });
  await page.goto('/');
  await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90000 });
  await page.getByTestId('start').tap();
  await expect.poll(async () => (await state(page))?.mode, { timeout: 60000 }).toBe('roam');
  await expect(page.locator('#reaction-dock')).toBeVisible();
  await expect(page.locator('#reaction-heart')).toBeVisible();
  await page.waitForTimeout(250);

  let info = await layout(page);
  expectLandscapeLayout(info);
  expect(info.dock.y).toBeLessThan(80);
  await page.screenshot({ path: `${out}/reactions-landscape-844.png` });

  // The active person sends; the companion replies live, then the sender answers back.
  await page.getByTestId('reaction-smile').tap();
  await expectSaid(page, 'Shubhiii → Shubham');
  await expect.poll(async () => (await state(page))?.reaction?.active?.senderId, { timeout: 30000 }).toBe('girl');
  await expectFloat(page, 'girl:smile:send');
  await expect.poll(async () => (await state(page))?.rig?.girl?.clip, { timeout: 30000 }).toBe('talk');

  await expect.poll(async () => (await state(page))?.reaction?.active, { timeout: 30000 }).toBeNull();
  await expectSaid(page, 'Shubham ne live jawab diya');
  await expectSaid(page, 'Shubhiii ne wapas bheja');
  await expectFloat(page, 'boy:smile:reply');
  await expectFloat(page, 'girl:smile:return');
  await expect.poll(async () => (await state(page))?.rig?.boy?.clip, { timeout: 30000 }).toBe('idle');
  const first = await state(page);
  expect(first.reaction.last).toMatchObject({ kind: 'smile', senderId: 'girl', recipientId: 'boy', replied: true, returned: true, completed: true });
  await expect.poll(async () => (await state(page))?.rig?.girl?.clip, { timeout: 30000 }).toBe('idle');

  // The other person can initiate a live reaction too.
  await page.locator('#settings-button').tap();
  await page.locator('#character-select').selectOption('boy');
  await page.locator('#settings-dialog button[value="close"]').tap();
  await expect.poll(async () => (await state(page))?.character, { timeout: 10000 }).toBe('boy');
  await expect(page.locator('#reaction-dock')).toBeVisible();
  await page.getByTestId('reaction-sparkle').tap();
  await expectSaid(page, 'Shubham → Shubhiii');
  await expect.poll(async () => (await state(page))?.reaction?.active?.senderId, { timeout: 30000 }).toBe('boy');
  await expect.poll(async () => (await state(page))?.reaction?.active, { timeout: 30000 }).toBeNull();
  await expectSaid(page, 'Shubhiii ne live jawab diya');
  await expectSaid(page, 'Shubham ne wapas bheja');
  await expectFloat(page, 'girl:sparkle:reply');
  await expectFloat(page, 'boy:sparkle:return');
  const second = await state(page);
  expect(second.reaction.last).toMatchObject({ kind: 'sparkle', senderId: 'boy', recipientId: 'girl', replied: true, returned: true, completed: true });
  expect(second.reaction.count).toBeGreaterThanOrEqual(2);

  // Small-phone landscape keeps the same priority layout clear of controls.
  await page.setViewportSize({ width: 667, height: 375 });
  await page.waitForTimeout(250);
  info = await layout(page);
  expectLandscapeLayout(info);
  await page.screenshot({ path: `${out}/reactions-landscape-667.png` });
  await page.setViewportSize({ width: 568, height: 320 });
  await page.waitForTimeout(250);
  info = await layout(page);
  expectLandscapeLayout(info);
  await expect(page.locator('#reaction-status')).toBeHidden();
  await page.screenshot({ path: `${out}/reactions-landscape-568.png` });

  // Photo mode hides the reaction dock, and roaming brings it back.
  await page.locator('#camera-button').tap();
  await expect.poll(async () => (await state(page))?.mode, { timeout: 10000 }).toBe('photo');
  await expect(page.locator('#reaction-dock')).toBeHidden();
  await page.locator('#close-photo').tap();
  await expect.poll(async () => (await state(page))?.mode, { timeout: 10000 }).toBe('roam');
  await expect(page.locator('#reaction-dock')).toBeVisible();

  expect(errors).toEqual([]);
  });
});
