import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { io as ioClient } from 'socket.io-client';

const out = 'test-results/screenshots';
const DEV_URL = 'http://127.0.0.1:5173';
const state = (page) => page.evaluate(() => window.__island?.getState());

function nextEvent(socket, event, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => { clearTimeout(timer); socket.off(event, handler); resolve(payload); };
    const timer = setTimeout(() => { socket.off(event, handler); reject(new Error(`timed out waiting for ${event}`)); }, timeout);
    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (error, response) => (error ? reject(error) : resolve(response)));
  });
}

function connectPartner() {
  return new Promise((resolve, reject) => {
    const socket = ioClient(DEV_URL, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 8000 });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

const overlaps = (a, b) => a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;

test.describe('play together live over Socket.IO', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('a phone creates a room and plays, chats and reacts with a live partner', async ({ page }) => {
    test.setTimeout(420000);
    await fs.mkdir(out, { recursive: true });
    await page.addInitScript(() => {
      localStorage.setItem('our-new-year-island:v1', JSON.stringify({
        version: 1, hasSelected: true, selected: 'boy', introSeen: true, pov: 'third',
        position: { x: 0, y: 0, z: 38 },
        settings: { language: 'hi', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: false },
      }));
    });
    const errors = [];
    page.on('pageerror', (error) => { errors.push(error.message); });
    let partner = null;

    try {
      await page.goto('/');
      await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90000 });
      await page.getByTestId('start').tap();
      await expect.poll(async () => (await state(page))?.mode, { timeout: 60000 }).toBe('roam');

      // The live panel opens from the header and sits in the clear mobile-landscape lane.
      await page.getByTestId('live-button').tap();
      await expect(page.locator('#live-panel')).toBeVisible();
      const layout = await page.evaluate(() => {
        const rect = (selector) => {
          const node = document.querySelector(selector);
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
        };
        return { viewport: { width: innerWidth, height: innerHeight }, panel: rect('#live-panel'), dock: rect('#reaction-dock'), map: rect('#mini-map'), joystick: rect('#joystick') };
      });
      expect(layout.panel).toBeTruthy();
      expect(layout.panel.x).toBeGreaterThanOrEqual(0);
      expect(layout.panel.y).toBeGreaterThanOrEqual(0);
      expect(layout.panel.right).toBeLessThanOrEqual(layout.viewport.width);
      expect(layout.panel.bottom).toBeLessThanOrEqual(layout.viewport.height);
      for (const [name, other] of [['dock', layout.dock], ['minimap', layout.map], ['joystick', layout.joystick]]) {
        expect(overlaps(layout.panel, other), `live panel must not overlap ${name}`).toBe(false);
      }

      // Room code and share link, then a partner joins over Socket.IO with the girl character.
      await page.getByTestId('live-create').tap();
      await expect(page.locator('#live-code-value')).toHaveText(/^[A-Z0-9]{4}$/, { timeout: 20000 });
      const code = (await page.locator('#live-code-value').textContent()).trim();
      await expect(page.locator('#live-link')).toHaveValue(new RegExp(`\\?room=${code}$`));
      await expect.poll(async () => (await state(page))?.live?.status, { timeout: 20000 }).toBe('waiting');
      await page.screenshot({ path: `${out}/live-room-waiting.png` });

      partner = await connectPartner();
      const joined = await emitAck(partner, 'room:join', { code, preferred: 'girl' });
      expect(joined).toMatchObject({ ok: true, code, actor: 'girl', partner: 'boy' });
      await expect.poll(async () => (await state(page))?.live?.status, { timeout: 20000 }).toBe('paired');
      expect((await state(page)).live).toMatchObject({ code, actor: 'boy', partner: 'girl' });
      await expect(page.locator('#live-partner')).toContainText('Shubhiii');
      await expect(page.locator('#live-status')).toContainText('Shubhiii ke saath live');
      await page.screenshot({ path: `${out}/live-room-paired.png` });

      // Live movement from the partner's phone drives the partner character.
      partner.emit('state', { x: 12, y: 0, z: 8, heading: 1.2, pose: 'walk', activity: '' });
      await expect.poll(async () => {
        const companion = (await state(page))?.companion;
        return companion ? companion.pose === 'walk' && companion.remotePartner && Math.hypot(companion.x - 12, companion.z - 8) < 0.01 : false;
      }, { timeout: 45000 }).toBe(true);
      partner.emit('state', { x: 15, y: 0, z: 8, heading: 1.5, pose: 'run', activity: '' });
      await expect.poll(async () => {
        const companion = (await state(page))?.companion;
        return companion ? companion.pose === 'run' && companion.x > 12 : false;
      }, { timeout: 30000 }).toBe(true);

      // Real chat arrives live while the chat panel is closed, counts as unread, and has no scripted reply.
      await page.getByTestId('live-close').tap();
      expect(await emitAck(partner, 'chat', { text: 'miss you' })).toMatchObject({ ok: true });
      await expect(page.getByTestId('chat-toggle')).toHaveClass(/has-unread/, { timeout: 20000 });
      await expect.poll(async () => (await state(page))?.chat, { timeout: 20000 }).toMatchObject({ unread: 1, pending: 0, count: 1 });
      await page.getByTestId('chat-toggle').tap();
      await expect(page.locator('.chat-message[data-from="girl"] .chat-message__text')).toHaveText('miss you');

      // Typing dots travel to the partner phone, and our reply arrives there.
      const typingPromise = nextEvent(partner, 'peer:typing');
      const partnerChat = nextEvent(partner, 'peer:chat');
      await page.locator('#chat-input').fill('love you');
      await expect(typingPromise).resolves.toEqual({ actor: 'boy', typing: true });
      await page.getByTestId('chat-input').press('Enter');
      await expect(partnerChat).resolves.toMatchObject({ from: 'boy', text: 'love you' });
      await expect(page.locator('.chat-message[data-from="boy"] .chat-message__text')).toHaveText('love you');
      await expect.poll(async () => (await state(page))?.chat, { timeout: 15000 }).toMatchObject({ pending: 0, count: 2, unread: 0 });
      await page.screenshot({ path: `${out}/live-chat.png` });

      // Reactions travel both ways.
      await page.getByTestId('chat-close').tap();
      const partnerReaction = nextEvent(partner, 'peer:reaction', 15000);
      await page.getByTestId('reaction-heart').tap();
      await expect(partnerReaction).resolves.toEqual({ actor: 'boy', kind: 'heart' });
      partner.emit('reaction', { kind: 'smile' });
      await expect.poll(async () => (await state(page))?.companion?.reaction, { timeout: 30000 }).toBe('smile');

      // The partner's phone drops: back to waiting, the companion returns to the follow AI, and the room survives a reconnect.
      partner.disconnect();
      await expect.poll(async () => (await state(page))?.live?.status, { timeout: 20000 }).toBe('waiting');
      await expect.poll(async () => (await state(page))?.companion?.remotePartner, { timeout: 15000 }).toBe(false);

      partner = await connectPartner();
      expect(await emitAck(partner, 'room:join', { code, preferred: 'girl' })).toMatchObject({ ok: true, actor: 'girl', partner: 'boy' });
      await expect.poll(async () => (await state(page))?.live?.status, { timeout: 20000 }).toBe('paired');
      await expect.poll(async () => (await state(page))?.companion?.remotePartner, { timeout: 15000 }).toBe(true);

      // The partner leaves for good; we can close the room from the panel.
      const partnerRoomLeave = nextEvent(partner, 'peer:peer', 15000).catch(() => null);
      await page.getByTestId('live-button').tap();
      await expect(page.locator('#live-panel')).toBeVisible();
      await page.getByTestId('live-leave').tap();
      await expect.poll(async () => (await state(page))?.live?.status, { timeout: 20000 }).toBe('offline');
      await expect.poll(async () => (await state(page))?.companion?.remotePartner, { timeout: 15000 }).toBe(false);
      await expect(page.locator('#live-solo')).toBeVisible();
      await partnerRoomLeave;
      expect(errors).toEqual([]);
    } finally {
      partner?.disconnect();
    }
  });
});
