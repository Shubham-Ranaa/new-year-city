import { describe, it, expect } from 'vitest';
import { BIKE_HOME, BIKE_LIMITS, createBikeState, createBikeModel, stepBike } from '../../src/bike.js';

const run = (state, movement, steps, dt = 1 / 60, options = {}) => {
  let next = state;
  for (let index = 0; index < steps; index += 1) next = stepBike(next, movement, dt, options);
  return next;
};

describe('bicycle physics', () => {
  it('starts parked and does nothing without time', () => {
    const state = createBikeState();
    expect(state).toMatchObject({ x: BIKE_HOME.x, z: BIKE_HOME.z, heading: BIKE_HOME.heading, speed: 0 });
    expect(stepBike(state, { x: 0, y: -1 }, 0)).toEqual(state);
  });

  it('pedals forward along its heading and rolls to a stop when released', () => {
    const start = createBikeState();
    const pedalling = run(start, { x: 0, y: -1 }, 90);
    expect(pedalling.speed).toBeGreaterThan(3);
    expect(pedalling.z).toBeGreaterThan(start.z + 1);
    expect(Math.abs(pedalling.x - start.x)).toBeLessThan(0.001);
    // Wheels turn in proportion to distance travelled.
    expect(pedalling.wheelSpin).toBeCloseTo((pedalling.z - start.z) / BIKE_LIMITS.wheelRadius, 1);

    const coasting = run(pedalling, { x: 0, y: 0 }, 360);
    expect(coasting.speed).toBeLessThan(pedalling.speed);
    expect(coasting.speed).toBeGreaterThanOrEqual(0);
    const stopped = run({ ...coasting, speed: 0.05 }, {}, 30);
    expect(stopped.speed).toBe(0);
  });

  it('never exceeds its top speed or reverse limit', () => {
    const open = { islandRadius: 100000 };
    const fast = run(createBikeState(), { x: 0, y: -1 }, 1200, 1 / 60, open);
    expect(fast.speed).toBeLessThanOrEqual(BIKE_LIMITS.maxSpeed + 1e-9);
    expect(fast.speed).toBeGreaterThan(BIKE_LIMITS.maxSpeed - 0.2);
    const reversing = run(createBikeState(), { x: 0, y: 1 }, 600, 1 / 60, open);
    expect(reversing.speed).toBeLessThan(0);
    expect(reversing.speed).toBeGreaterThanOrEqual(-BIKE_LIMITS.maxReverse - 1e-9);
    expect(reversing.z).toBeLessThan(BIKE_HOME.z);
  });

  it('brakes hard before reversing', () => {
    const moving = run(createBikeState(), { x: 0, y: -1 }, 120);
    expect(moving.speed).toBeGreaterThan(4);
    const braked = stepBike(moving, { x: 0, y: 1 }, 0.1);
    expect(braked.speed).toBeLessThan(moving.speed - 0.4);
    expect(braked.speed).toBeGreaterThan(0);
    const stopped = run(moving, { x: 0, y: 1 }, 600);
    expect(stopped.speed).toBeLessThanOrEqual(0);
  });

  it('cannot turn in place, and turns right with a balanced lean at speed', () => {
    const still = run(createBikeState(), { x: 1, y: 0 }, 60);
    expect(still.heading).toBe(BIKE_HOME.heading);
    expect(still.x).toBe(BIKE_HOME.x);

    const rolling = run(createBikeState(), { x: 0, y: -1 }, 120);
    const rightTurn = run(rolling, { x: 1, y: -1 }, 45);
    expect(rightTurn.heading).toBeLessThan(rolling.heading);
    expect(rightTurn.steer).toBeLessThan(0);
    expect(rightTurn.x).toBeLessThan(rolling.x);
    expect(rightTurn.lean).toBeGreaterThan(0.15);
    expect(rightTurn.lean).toBeLessThanOrEqual(BIKE_LIMITS.maxLean);

    const leftTurn = run(rolling, { x: -1, y: -1 }, 45);
    expect(leftTurn.heading).toBeGreaterThan(rolling.heading);
    expect(leftTurn.steer).toBeGreaterThan(0);
    expect(leftTurn.x).toBeGreaterThan(rolling.x);
    expect(leftTurn.lean).toBeLessThan(-0.15);
  });

  it('reduces steering lock at high speed', () => {
    const slow = createBikeState({ speed: 1 });
    const fast = createBikeState({ speed: 9 });
    const slowTurn = run(slow, { x: 1, y: -1 }, 60);
    const fastTurn = run(fast, { x: 1, y: -1 }, 60);
    expect(Math.abs(fastTurn.steer)).toBeLessThan(Math.abs(slowTurn.steer));
  });

  it('stops against buildings instead of riding through them', () => {
    const colliders = [{ type: 'box', x: 0, z: 50, width: 6, depth: 4 }];
    const blocked = run(createBikeState({ speed: 6 }), { x: 0, y: -1 }, 180, 1 / 60, { colliders });
    expect(blocked.z).toBeLessThanOrEqual(48.0001);
    expect(blocked.speed).toBeLessThan(1.5);

    const tower = [{ type: 'circle', x: 0, z: 60, radius: 4.2 }];
    const around = run(createBikeState({ x: 0, z: 52, heading: 0, speed: 5 }), { x: 0, y: -1 }, 240, 1 / 60, { colliders: tower });
    expect(Math.hypot(around.x - 0, around.z - 60)).toBeGreaterThanOrEqual(4.2 - 0.0001);
  });

  it('stays on the island and off the water line', () => {
    const edge = createBikeState({ x: 94, z: 0, heading: Math.PI / 2, speed: 8 });
    const ridden = run(edge, { x: 0, y: -1 }, 240, 1 / 60, { islandRadius: 97 });
    expect(Math.hypot(ridden.x, ridden.z)).toBeLessThanOrEqual(97.0001);
    expect(ridden.x).toBeGreaterThan(94);
  });
});

describe('bicycle model', () => {
  it('builds a steered, leaning bicycle with two wheels and a crank', () => {
    const model = createBikeModel();
    expect(model.root.name).toBe('our-bicycle');
    expect(model.wheels).toHaveLength(2);
    expect(model.lean.parent).toBe(model.yaw);
    expect(model.fork.parent).toBe(model.lean);
    expect(model.crank.parent).toBe(model.lean);
  });
});
