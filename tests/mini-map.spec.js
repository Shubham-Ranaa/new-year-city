import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

const out = 'test-results/screenshots';
const BOUNDS = { minX: -110, maxX: 110, minZ: -100, maxZ: 116 };
const project = ({ x, z }) => ({
  x: Math.min(98, Math.max(2, (x - BOUNDS.minX) / (BOUNDS.maxX - BOUNDS.minX) * 100)),
  y: Math.min(98, Math.max(2, (z - BOUNDS.minZ) / (BOUNDS.maxZ - BOUNDS.minZ) * 100)),
});

async function markerGeometry(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.mini-map__canvas').getBoundingClientRect();
    const marker = (id) => {
      const box = document.getElementById(id).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
    };
    return { canvas: { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height }, girl: marker('map-girl'), boy: marker('map-boy') };
  });
}

const pct = (point, canvas, axis) => axis === 'x'
  ? (point.x - canvas.x) / canvas.width * 100
  : (point.y - canvas.y) / canvas.height * 100;

async function inspectLayout(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.mini-map__canvas').getBoundingClientRect();
    const pins = [...document.querySelectorAll('.map-pin')].map((pin) => {
      const box = pin.getBoundingClientRect();
      return {
        place: pin.dataset.travel, label: pin.dataset.label, text: pin.textContent.trim(),
        aria: pin.getAttribute('aria-label'), glyph: pin.querySelector('.map-pin__glyph')?.textContent.trim(),
        x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height,
      };
    });
    const people = ['map-girl', 'map-boy'].map((id) => {
      const node = document.getElementById(id);
      const box = node.getBoundingClientRect();
      return { id, active: node.classList.contains('is-active'), x: box.x + box.width / 2, y: box.y + box.height / 2, visible: box.width > 0 && box.height > 0 };
    });
    return { canvas: { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height }, pins, people };
  });
}

function expectCleanLayout(layout) {
  expect(layout.pins).toHaveLength(6);
  for (const pin of layout.pins) {
    expect(pin.text).toBe(pin.glyph);
    expect(pin.text.length).toBeLessThanOrEqual(2);
    expect(pin.width).toBeLessThanOrEqual(24);
    expect(pin.height).toBeLessThanOrEqual(24);
    expect(pin.x - pin.width / 2).toBeGreaterThanOrEqual(layout.canvas.x - 1);
    expect(pin.x + pin.width / 2).toBeLessThanOrEqual(layout.canvas.x + layout.canvas.width + 1);
    expect(pin.y - pin.height / 2).toBeGreaterThanOrEqual(layout.canvas.y - 1);
    expect(pin.y + pin.height / 2).toBeLessThanOrEqual(layout.canvas.y + layout.canvas.height + 1);
  }
  for (let a = 0; a < layout.pins.length; a += 1) {
    for (let b = a + 1; b < layout.pins.length; b += 1) {
      const first = layout.pins[a]; const second = layout.pins[b];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      expect(distance, `${first.place} overlaps ${second.place}`).toBeGreaterThan((first.width + second.width) / 2 + 1);
    }
  }
  for (const person of layout.people) {
    expect(person.visible).toBe(true);
    expect(person.x).toBeGreaterThan(layout.canvas.x);
    expect(person.x).toBeLessThan(layout.canvas.x + layout.canvas.width);
    expect(person.y).toBeGreaterThan(layout.canvas.y);
    expect(person.y).toBeLessThan(layout.canvas.y + layout.canvas.height);
  }
  expect(layout.people.filter((person) => person.active)).toHaveLength(1);
}

test('minimap stays readable and tracks both characters live', async ({ page }) => {
  test.setTimeout(180000);
  await fs.mkdir(out, { recursive: true });
  await page.addInitScript(() => {
    localStorage.setItem('our-new-year-island:v1', JSON.stringify({
      version: 1, hasSelected: true, selected: 'girl', introSeen: true, pov: 'third',
      position: { x: 0, y: 0, z: 38 },
      settings: { language: 'hi', music: 0, effects: 0, sensitivity: 1, joystickSize: 1, quality: 'low', muted: true, reducedMotion: true },
    }));
  });
  const errors = [];
  page.on('pageerror', (error) => { errors.push(error.message); });
  await page.goto('/');
  await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90000 });
  await page.getByTestId('start').click();
  await expect.poll(() => page.evaluate(() => window.__island?.getState()?.mode), { timeout: 60000 }).toBe('roam');
  await expect(page.locator('#mini-map')).toBeVisible();
  await expect(page.locator('#map-title')).toHaveText('Island ka naksha');
  await expect(page.locator('#map-girl-label')).toHaveText('Shubhiii');
  await expect(page.locator('#map-boy-label')).toHaveText('Boy');
  await page.waitForTimeout(250);

  let layout = await inspectLayout(page);
  expectCleanLayout(layout);
  expect(layout.pins.map((pin) => pin.text)).toEqual(['✦', '♪', '♧', '▱', '≈', '🚲']);
  expect(layout.pins.find((pin) => pin.place === 'bench')?.label).toBe('Hamara letter');
  expect(layout.pins.find((pin) => pin.place === 'bike')?.label).toBe('Bicycle');
  const girlPin = layout.pins.find((pin) => pin.place === 'tower');

  // Both markers sit at their characters' live world positions.
  let state = await page.evaluate(() => window.__island.getState());
  let geometry = await markerGeometry(page);
  let expectedGirl = project({ x: state.rig.girl.position[0], z: state.rig.girl.position[2] });
  let expectedBoy = project({ x: state.rig.boy.position[0], z: state.rig.boy.position[2] });
  expect(pct(geometry.girl, geometry.canvas, 'x')).toBeCloseTo(expectedGirl.x, 0);
  expect(pct(geometry.girl, geometry.canvas, 'y')).toBeCloseTo(expectedGirl.y, 0);
  expect(pct(geometry.boy, geometry.canvas, 'x')).toBeCloseTo(expectedBoy.x, 0);
  expect(pct(geometry.boy, geometry.canvas, 'y')).toBeCloseTo(expectedBoy.y, 0);
  expect(layout.people.find((person) => person.id === 'map-girl')?.active).toBe(true);
  await page.screenshot({ path: `${out}/map-desktop.png` });

  // Walking moves the active marker and the companion marker with live positions.
  const before = { girl: geometry.girl, boy: geometry.boy, state };
  await page.keyboard.down('w');
  await expect.poll(() => page.evaluate(() => window.__island.getState().rig.girl.position[2]), { timeout: 15000 }).toBeLessThan(state.rig.girl.position[2] - 0.8);
  await page.keyboard.up('w');
  await expect.poll(async () => {
    const next = await page.evaluate(() => window.__island.getState());
    return next.rig.boy.position[2];
  }, { timeout: 20000 }).toBeLessThan(before.state.rig.boy.position[2] - 0.1);
  await page.waitForTimeout(250);
  geometry = await markerGeometry(page);
  state = await page.evaluate(() => window.__island.getState());
  expectedGirl = project({ x: state.rig.girl.position[0], z: state.rig.girl.position[2] });
  expectedBoy = project({ x: state.rig.boy.position[0], z: state.rig.boy.position[2] });
  expect(geometry.girl.y).toBeLessThan(before.girl.y - 0.2);
  expect(geometry.boy.y).toBeLessThan(before.boy.y);
  expect(pct(geometry.girl, geometry.canvas, 'x')).toBeCloseTo(expectedGirl.x, 0);
  expect(pct(geometry.girl, geometry.canvas, 'y')).toBeCloseTo(expectedGirl.y, 0);
  expect(pct(geometry.boy, geometry.canvas, 'x')).toBeCloseTo(expectedBoy.x, 0);
  expect(pct(geometry.boy, geometry.canvas, 'y')).toBeCloseTo(expectedBoy.y, 0);

  // Language switching must never write place names into the tiny circular pins.
  await page.locator('#settings-button').click();
  await page.locator('#language').selectOption('en');
  await expect(page.locator('#map-title')).toHaveText('Island map');
  await expect(page.locator('#settings-dialog button[value="close"]')).toBeVisible();
  await page.locator('#settings-dialog button[value="close"]').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('our-new-year-island:v1')).settings.language)).toBe('en');
  layout = await inspectLayout(page);
  expectCleanLayout(layout);
  expect(layout.pins.map((pin) => pin.text)).toEqual(['✦', '♪', '♧', '▱', '≈', '🚲']);
  expect(layout.pins.find((pin) => pin.place === 'bench')?.label).toBe('Our letter');
  expect(layout.pins.find((pin) => pin.place === 'bike')?.label).toBe('Bicycle');
  expect(layout.pins.find((pin) => pin.place === 'bench')?.aria).toContain('Our letter');
  expect(girlPin).toBeTruthy();

  // Compact mobile layout keeps the same clean, separated pins and both people.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  layout = await inspectLayout(page);
  expectCleanLayout(layout);
  await page.screenshot({ path: `${out}/map-mobile.png` });
  expect(errors).toEqual([]);
});
