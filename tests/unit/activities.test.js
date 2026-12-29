import { describe, it, expect, vi, beforeEach } from 'vitest';
import { countdownState, MidnightClock, kolkataParts } from '../../src/tower.js';
import { stepBoat } from '../../src/boat.js';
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
  it('accepts only a finite number of curated local photos', () => {
    const valid = validatePhotoManifest([{ src: '/photos/us.jpg', alt: 'Us ♡' }, { src: '/photos/us.jpg' }, { src: 'https://tracker.invalid/a.jpg' }, { src: '/photos/../secret.jpg' }]);
    expect(valid).toEqual([{ src: '/photos/us.jpg', alt: 'Us ♡', placeholder: false }]);
    expect(heartLayout(valid.length).length).toBe(1);
  });
});
