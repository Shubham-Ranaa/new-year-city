import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

const out = 'test-results/screenshots';
const state = (page) => page.evaluate(() => window.__island?.getState());

async function chatLayout(page) {
  return page.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      panel: rect('#chat-panel'),
      messages: rect('#chat-messages'),
      input: rect('#chat-input'),
      send: rect('#chat-send'),
      dock: rect('#reaction-dock'),
      map: rect('#mini-map'),
      joystick: rect('#joystick'),
    };
  });
}

// Software WebGL can drop to a frame every few seconds, so the test advances the chat clock itself
// instead of waiting for real frames. The timed behaviour itself is covered by tests/unit/chat.test.js.
const advanceChat = (page, seconds) => page.evaluate((value) => window.__islandDebug?.chat?.update(value), seconds);

const overlaps = (a, b) => a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;

// Floating bubbles above the two people must never sit on top of one another.
function expectBubblesClear(rects) {
  expect(rects.length).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const hit = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      expect(hit, `bubbles "${a.text}" and "${b.text}" must not overlap`).toBe(false);
    }
  }
}

// Two lines from one speaker plus the companion's typing dots, laid out on one synchronous tick
// so the check does not depend on how many slow software-WebGL frames happen to run.
const bubbleScenario = (page) => page.evaluate(() => {
  const chat = window.__islandDebug.chat;
  chat.cancel();
  chat.open();
  chat.send('hi');
  chat.send('miss you');
  chat.update(0.5);
  return [...document.querySelectorAll('.chat-bubble')].map((node) => {
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, text: node.textContent, opacity: getComputedStyle(node).opacity };
  }).filter((bubble) => bubble.opacity !== '0');
});

function expectPanelFits(info) {
  expect(info.panel, 'chat panel visible').toBeTruthy();
  expect(info.panel.x).toBeGreaterThanOrEqual(0);
  expect(info.panel.y).toBeGreaterThanOrEqual(0);
  expect(info.panel.right).toBeLessThanOrEqual(info.viewport.width);
  expect(info.panel.bottom).toBeLessThanOrEqual(info.viewport.height);
  expect(info.panel.height).toBeGreaterThan(90);
  expect(overlaps(info.panel, info.dock), 'chat panel stays below the reaction dock').toBe(false);
  expect(overlaps(info.panel, info.map), 'chat panel stays clear of the minimap').toBe(false);
  expect(overlaps(info.panel, info.joystick), 'chat panel stays clear of the joystick').toBe(false);
  for (const [name, target] of [['input', info.input], ['send', info.send]]) {
    expect(target, `${name} visible`).toBeTruthy();
    expect(target.y).toBeGreaterThanOrEqual(info.panel.y - 1);
    expect(target.bottom).toBeLessThanOrEqual(info.panel.bottom + 1);
  }
  expect(info.send.width).toBeGreaterThanOrEqual(44);
  expect(info.send.height).toBeGreaterThanOrEqual(38);
}

test.describe('live chat on mobile landscape', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('both people chat live and the panel fits mobile landscape', async ({ page }) => {
    test.setTimeout(360000);
    await fs.mkdir(out, { recursive: true });
    await page.addInitScript(() => {
      localStorage.setItem('our-new-year-island:v1', JSON.stringify({
        version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
        position: { x: 0, y: 0, z: 38 },
        settings: { language: 'hi', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: false },
      }));
    });
    const errors = [];
    page.on('pageerror', (error) => { errors.push(error.message); });
    await page.goto('/');
    await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90000 });
    await page.getByTestId('start').tap();
    await expect.poll(async () => (await state(page))?.mode, { timeout: 60000 }).toBe('roam');

    const toggle = page.getByTestId('chat-toggle');
    await expect(toggle).toBeVisible();
    const toggleBox = await toggle.boundingBox();
    expect(toggleBox.width).toBeGreaterThanOrEqual(44);
    expect(toggleBox.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#chat-panel')).toBeHidden();

    await toggle.tap();
    await expect(page.locator('#chat-panel')).toBeVisible();
    expectPanelFits(await chatLayout(page));
    await page.screenshot({ path: `${out}/chat-landscape-844.png` });

    // Writing happens in the chat box, not in the game controls.
    await page.locator('#chat-input').fill('miss you');
    await page.getByTestId('chat-send').tap();
    await expect(page.locator('.chat-message[data-from="girl"]')).toHaveCount(1);
    await expect(page.locator('.chat-message[data-from="girl"] .chat-message__text')).toHaveText('miss you');
    await expect(page.locator('#chat-input')).toHaveValue('');
    await advanceChat(page, 3);
    await expect(page.locator('.chat-message[data-from="boy"]')).toHaveCount(1, { timeout: 15000 });
    await expect(page.locator('.chat-message[data-from="boy"] .chat-message__text')).toContainText('Shubhiii');
    await page.screenshot({ path: `${out}/chat-landscape-844-reply.png` });
    const first = await state(page);
    expect(first.chat).toMatchObject({ open: true, unread: 0, pending: 0, count: 2, typing: null });
    expect(first.chat.last).toMatchObject({ from: 'boy', to: 'girl', reply: true });

    // A quick chip sends too, and closing early counts the reply as unread.
    await page.locator('[data-chat-quick]').first().tap();
    await expect(page.locator('.chat-message[data-from="girl"]')).toHaveCount(2);
    await page.getByTestId('chat-close').tap();
    await expect(page.locator('#chat-panel')).toBeHidden();
    await advanceChat(page, 0.5);
    await advanceChat(page, 3);
    await expect.poll(async () => (await state(page))?.chat?.unread, { timeout: 10000 }).toBe(1);
    await expect(toggle).toHaveClass(/has-unread/);
    await expect(toggle).toHaveAttribute('data-unread', '1');
    await toggle.tap();
    await expect(page.locator('#chat-panel')).toBeVisible();
    await expect(toggle).not.toHaveClass(/has-unread/);
    expect((await state(page)).chat.unread).toBe(0);

    // Small landscape phones keep the panel inside the viewport.
    await page.setViewportSize({ width: 667, height: 375 });
    await page.waitForTimeout(250);
    expectPanelFits(await chatLayout(page));
    await page.screenshot({ path: `${out}/chat-landscape-667.png` });
    await page.setViewportSize({ width: 568, height: 320 });
    await page.waitForTimeout(250);
    expectPanelFits(await chatLayout(page));
    await page.screenshot({ path: `${out}/chat-landscape-568.png` });
    await page.setViewportSize({ width: 844, height: 390 });

    // The other person can write, and the companion answers in their voice.
    await page.getByTestId('chat-close').tap();
    await page.locator('#settings-button').tap();
    await page.locator('#character-select').selectOption('boy');
    await page.getByTestId('settings-done').tap();
    await expect.poll(async () => (await state(page))?.character, { timeout: 10000 }).toBe('boy');
    await toggle.tap();
    await expect(page.locator('#chat-panel')).toBeVisible();
    await page.locator('#chat-input').fill('chalo bike pe');
    await page.locator('#chat-input').press('Enter');
    await expect(page.locator('.chat-message[data-from="boy"]')).toHaveCount(3);
    await advanceChat(page, 3);
    await expect(page.locator('.chat-message[data-from="girl"]')).toHaveCount(3, { timeout: 10000 });
    const second = await state(page);
    expect(second.chat.count).toBe(6);
    expect(second.chat.last).toMatchObject({ from: 'girl', to: 'boy', reply: true });
    expect(second.chat.last.text).toContain('Shubham');
    await expect(page.locator('#chat-typing')).toBeHidden({ timeout: 15000 });

    // Floating bubbles: two lines from one person stack above each other, and the companion's
    // typing dots beside them stay clear too.
    expectBubblesClear(await bubbleScenario(page));
    await page.locator('#chat-panel').screenshot({ path: `${out}/chat-panel-mobile.png` });
    await advanceChat(page, 3);

    // Typing in chat must not steer the character.
    const before = await page.evaluate(() => window.__island.getState().position);
    await page.locator('#chat-input').fill('wasd e space');
    await page.locator('#chat-input').press('Enter');
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => window.__island.getState().position);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.35);

    await expect(toggle).toHaveClass(/is-open/);
    expect(errors).toEqual([]);
  });
});
