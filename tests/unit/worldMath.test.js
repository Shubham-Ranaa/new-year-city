import { describe, expect, it } from 'vitest';
import { clamp, clampBoat, distance2D, isWalkable, moveCircle, nearestSpot, pointInCollider, worldToMap } from '../../src/worldMath.js';

describe('deterministic island geometry', () => {
  it('clamps numeric input and accepts only real geometric input', () => {
    expect(clamp(-2, 0, 1)).toBe(0);
    expect(clamp(NaN, 0, 1)).toBe(0);
    expect(distance2D({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(5);
  });
  it('prevents crossing a building or the coastline in a single frame', () => {
    const house = { type: 'circle', x: 3, z: 0, radius: 1.5 };
    const colliders = [house];
    const stopped = moveCircle({ x: -3, z: 0 }, { x: 7, z: 0 }, 0.42, { colliders });
    expect(Math.hypot(stopped.x - house.x, stopped.z - house.z)).toBeGreaterThanOrEqual(house.radius);
    const coast = moveCircle({ x: 88, z: 0 }, { x: 100, z: 0 }, 0.42, {});
    expect(Math.hypot(coast.x, coast.z)).toBeLessThanOrEqual(91);
    expect(moveCircle({ x: 0, z: 96 }, { x: 0, z: 106 }, 0.42, {}).x).toBe(0);
    expect(moveCircle({ x: 0, z: 96 }, { x: 0, z: 106 }, 0.42, {}).z).toBeCloseTo(106, 8);
    expect(pointInCollider(3, 0, house)).toBe(true);
    expect(isWalkable(92, 0, {})).toBe(false);
  });
  it('finds an activity from the actual spot map format', () => {
    const spots = { boat: { x: 12, z: 12, radius: 5, action: 'boat' } };
    expect(nearestSpot(10, 12, spots)).toMatchObject({ action: 'boat', id: 'boat' });
    expect(nearestSpot(20, 12, spots)).toBeNull();
  });
  it('bounds a circular route without losing the current coordinates', () => {
    expect(clampBoat({ x: 5, z: 110 })).toEqual({ x: 5, z: 110 });
    expect(clampBoat({ x: 5, z: 160 })).toEqual({ x: 5, z: 142 });
  });
  it('projects live world positions into the minimap percentages', () => {
    expect(worldToMap({ x: 0, z: 8 })).toEqual({ x: 50, y: 50 });
    expect(worldToMap({ x: -999, z: 999 })).toEqual({ x: 2, y: 98 });
    expect(worldToMap({ x: NaN, z: undefined })).toEqual({ x: 50, y: 100 / 216 * 100 });
    const tower = worldToMap({ x: 0, z: -7 });
    const dance = worldToMap({ x: 15, z: 6 });
    const balloon = worldToMap({ x: -34, z: 16 });
    const bench = worldToMap({ x: -14, z: 86 });
    const boat = worldToMap({ x: 4.3, z: 100 });
    for (const point of [tower, dance, balloon, bench, boat]) {
      expect(point.x).toBeGreaterThanOrEqual(2);expect(point.x).toBeLessThanOrEqual(98);
      expect(point.y).toBeGreaterThanOrEqual(2);expect(point.y).toBeLessThanOrEqual(98);
    }
    expect(balloon.x).toBeLessThan(tower.x);expect(tower.x).toBeLessThan(dance.x);
    expect(tower.y).toBeLessThan(dance.y);expect(bench.y).toBeLessThan(boat.y);
  });
});

