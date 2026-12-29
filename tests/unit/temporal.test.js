import { describe, expect, it } from 'vitest';
import { countdownState, clockAngles, kolkataParts } from '../../src/tower';
import { nextBalloonAltitude } from '../../src/balloon';
import { nextTypewriterIndex, validateLetter } from '../../src/letter';
import { heartLayout } from '../../src/heartPhotos';

describe('core temporal state', () => {
  it('uses Asia/Kolkata midnight, not the displayed host UTC zone', () => {
    expect(countdownState(new Date('2026-12-31T18:29:00Z'))).toMatchObject({ seconds: 60, isCountingDown: true });
    expect(countdownState(new Date('2026-12-31T18:29:57Z'))).toMatchObject({ seconds: 3, isCountingDown: true });
    expect(countdownState(new Date('2026-12-31T18:30:00Z'))).toMatchObject({ seconds: 0, isJustMidnight: true });
    expect(countdownState(new Date('2026-12-29T12:00:00Z'))).toMatchObject({ days: 2, isCountingDown: false });
  });
  it('sets the real clock hands from the shared device instant', () => {
    const angles = clockAngles(new Date('2026-12-31T08:30:15Z'));
    expect(angles.hours).toBeCloseTo(-(2 + 15 / 3600) / 12 * Math.PI * 2);
    expect(angles.minutes).toBeCloseTo(-(15 / 3600) * Math.PI * 2);
  });
  it('bounds balloon rise and ensures landing reaches ground', () => {
    expect(nextBalloonAltitude(30, 1, 2)).toBe(33);
    expect(nextBalloonAltitude(5, -1, 2)).toBe(0);
    expect(nextBalloonAltitude(2, 0, 0.5, true)).toBe(0);
  });
  it('advances real typewriter state without skipping past a line', () => {
    expect(nextTypewriterIndex('Shubhiii', 0.1, 32)).toBe(3);
    expect(nextTypewriterIndex('Shubhiii', 30, 32)).toBe(8);
    expect(validateLetter({ lines: [{ text: 'Hi', pauseMs: 80000 }], signature: 'shubham' })).toEqual([{ text: 'Hi', pauseMs: 10000 }]);
    expect(() => validateLetter({ lines: [] })).toThrow();
  });
  it('lays out nine actual parametric heart-photo positions', () => {
    expect(heartLayout(9)).toHaveLength(9);
    expect(heartLayout(12)[3].x).toBeCloseTo(16);
    expect(heartLayout(12)[3].y).toBeCloseTo(4);
    expect(() => heartLayout(0)).toThrow(/integer/);
  });
});
