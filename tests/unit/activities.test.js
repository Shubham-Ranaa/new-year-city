import { describe, it, expect, vi, beforeEach } from 'vitest';
import { countdownState, MidnightClock, kolkataParts } from '../../src/tower.js';
import { stepBoat, BOAT_WATER } from '../../src/boat.js';
import { heartLayout, validatePhotoManifest } from '../../src/heartPhotos.js';

describe('midnight clock', () => {
  it('is a one-shot for real midnight and never marks preview as seen', () => {
    const listeners = new Map();
    vi.stubGlobal('document', { addEventListener: vi.fn((name, fn) => listeners.set(name, fn)), removeEventListener: vi.fn() });
    let now = new Date('2026-12-31T18:29:57Z');
    const fired = vi.fn();
    const clock = new MidnightClock([], { now: () => now, onMidnight: fired });
    for (let second = 0; second < 15; second++) { now = new Date(Date.parse('2026-12-31T18:29:57Z') + second * 1000); clock.update(1); }
    expect(fired).toHaveBeenCalledTimes(1);
    expect(fired.mock.calls[0][0]).toEqual({ preview: false });
    expect(clock.update(1, { finaleActive: false, finaleSeen: true }).isJustMidnight).toBe(true);
    now = new Date('2026-12-31T18:31:01Z');
    expect(clock.update(1, { finaleActive: false, finaleSeen: true }).isJustMidnight).toBe(false);
    clock.startPreview(); clock.update(7);
    expect(fired).toHaveBeenLastCalledWith({ preview: true });
  });
  it('resyncs device time after a tab lifecycle event', () => {
    const events = [];
    vi.stubGlobal('document', { hidden: false, addEventListener: (name, fn) => events.push(fn), removeEventListener: vi.fn() });
    const onResync = vi.fn();
    const clock = new MidnightClock([], { now: () => new Date('2027-01-01T02:00:00Z'), onResync });
    events.forEach(event => event());
    expect(onResync).toHaveBeenCalledTimes(1);
    expect(clock.update(0).isNewYear).toBe(true);
    expect(kolkataParts(new Date('2027-01-01T00:00:00Z')).year).toBe(2027);
  });
});

describe('boat geometry and provider gallery filtering', () => {
  it('moves on water, stays off land, and respects a bounded route', () => {
    const start = { x: 5, z: 104, heading: 0, speed: 0 };
    const next = stepBoat(start, { x: 0, y: -1 }, 1);
    expect(next.z).toBeGreaterThan(104);
    const crossLand = stepBoat({ ...start, x: 45, z: 105, heading: Math.PI, speed: 6 }, { x: 0, y: 0 }, 1);
    expect(Math.hypot(crossLand.x, crossLand.z)).toBeGreaterThanOrEqual(103);
    let far = start;
    for (let i = 0; i < 200; i++) far = stepBoat(far, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(far.x-5, far.z-100)).toBeLessThanOrEqual(42.001);
  });
  it('turns to the helm side: right input swings right of the chase camera', () => {
    const start = { x: 5, z: 104, heading: 0, speed: 4 };
    const straight = stepBoat(start, { x: 0, y: 0 }, 0.4);
    const right = stepBoat(start, { x: 1, y: 0 }, 0.4);
    const left = stepBoat(start, { x: -1, y: 0 }, 0.4);
    // Camera sits behind the boat looking along +z; screen right is -x.
    expect(right.heading).toBeLessThan(start.heading);
    expect(right.x).toBeLessThan(straight.x);
    expect(left.heading).toBeGreaterThan(start.heading);
    expect(left.x).toBeGreaterThan(straight.x);
  });
  it('keeps the hull in the water ring and never sails onto the island', () => {
    let coming = { x: 30, z: 126, heading: Math.PI, speed: 6 };
    for (let i = 0; i < 80; i += 1) coming = stepBoat(coming, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(coming.x, coming.z)).toBeGreaterThanOrEqual(BOAT_WATER.minRadius - 1e-6);
    expect(coming.z).toBeGreaterThan(106);
    // Steering along the beach slides around it instead of crossing the sand.
    let shoreHug = { x: 112, z: 0, heading: -Math.PI / 2, speed: 5 };
    for (let i = 0; i < 120; i += 1) shoreHug = stepBoat(shoreHug, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(shoreHug.x, shoreHug.z)).toBeGreaterThanOrEqual(BOAT_WATER.minRadius - 1e-6);
    // Sailing across the shore from the side is blocked too.
    let sideways = { x: 60, z: 96, heading: -Math.PI / 2, speed: 6 };
    for (let i = 0; i < 80; i += 1) sideways = stepBoat(sideways, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(sideways.x, sideways.z)).toBeGreaterThanOrEqual(BOAT_WATER.minRadius - 1e-6);
    // The far sea limit still holds.
    let outward = { x: 5, z: 104, heading: 0, speed: 6 };
    for (let i = 0; i < 120; i += 1) outward = stepBoat(outward, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(outward.x, outward.z)).toBeLessThanOrEqual(BOAT_WATER.maxRadius + 1e-6);
  });
  it('can leave the dock bay into open water and come back to it', () => {
    let leaving = { x: 5, z: 104, heading: 0, speed: 0 };
    for (let i = 0; i < 50; i += 1) leaving = stepBoat(leaving, { x: 0, y: -1 }, 0.1);
    expect(Math.hypot(leaving.x, leaving.z)).toBeGreaterThan(BOAT_WATER.minRadius);
    expect(leaving.z).toBeGreaterThan(114);
    let returning = { x: 5, z: 121, heading: Math.PI, speed: 3 };
    for (let i = 0; i < 60; i += 1) returning = stepBoat(returning, { x: 0, y: -1 }, 0.1);
    expect(Math.abs(returning.x - 5)).toBeLessThan(0.01);
    expect(returning.z).toBeGreaterThan(100);
    expect(returning.z).toBeLessThan(105);
  });
  it('accepts only a finite number of curated local photos', () => {
    const valid = validatePhotoManifest([{ src: '/photos/us.jpg', alt: 'Us ♡' }, { src: '/photos/us.jpg' }, { src: 'https://tracker.invalid/a.jpg' }, { src: '/photos/../secret.jpg' }]);
    expect(valid).toEqual([{ src: '/photos/us.jpg', alt: 'Us ♡', placeholder: false }]);
    expect(heartLayout(valid.length).length).toBe(1);
  });
});
