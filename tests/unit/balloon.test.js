import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { BALLOON_HOME, BALLOON_BOUNDS, stepBalloonFlight, BalloonRide } from '../../src/balloon.js';

function makeActor() {
  return {
    play: vi.fn(),
    mixer: { update: vi.fn() },
    holder: { position: new THREE.Vector3(), rotation: { x: 0, y: 0, z: 0 } },
  };
}

describe('manual six-way balloon flight', () => {
  it('stays parked at ground level until a control is held', () => {
    let state = { x: BALLOON_HOME.x, z: BALLOON_HOME.z, altitude: 0 };
    for (let i = 0; i < 120; i += 1) state = stepBalloonFlight(state, {}, 0.05);
    expect(state).toEqual({ x: BALLOON_HOME.x, z: BALLOON_HOME.z, altitude: 0 });

    const rising = stepBalloonFlight(state, { vertical: 1 }, 0.5);
    expect(rising.altitude).toBeCloseTo(3);
    expect(rising.x).toBeCloseTo(BALLOON_HOME.x);
    expect(rising.z).toBeCloseTo(BALLOON_HOME.z);
  });

  it('maps forward/back and left/right relative to the fixed chase camera', () => {
    const start = { x: 0, z: 0, altitude: 10 };
    const forward = stepBalloonFlight(start, { x: 0, y: -1 }, 0.5);
    const back = stepBalloonFlight(start, { x: 0, y: 1 }, 0.5);
    const right = stepBalloonFlight(start, { x: 1, y: 0 }, 0.5);
    const left = stepBalloonFlight(start, { x: -1, y: 0 }, 0.5);
    expect(forward.x).toBeLessThan(0);
    expect(forward.z).toBeLessThan(0);
    expect(back.x).toBeCloseTo(-forward.x);
    expect(back.z).toBeCloseTo(-forward.z);
    expect(right.x).toBeGreaterThan(0);
    expect(right.z).toBeLessThan(0);
    expect(left.x).toBeCloseTo(-right.x);
    expect(left.z).toBeCloseTo(-right.z);
    expect(forward.x * right.x + forward.z * right.z).toBeCloseTo(0);
    expect(forward.altitude).toBe(10);
  });

  it('gives diagonal movement the same speed and bounded horizontal flight', () => {
    const start = { x: 0, z: 0, altitude: 10 };
    const diagonal = stepBalloonFlight(start, { x: 1, y: -1 }, 1);
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(8);
    let edge = { ...start };
    for (let i = 0; i < 100; i += 1) edge = stepBalloonFlight(edge, { x: 1, y: 0, vertical: -1 }, 0.3);
    expect(edge.x).toBe(BALLOON_BOUNDS.maxX);
    expect(edge.z).toBe(BALLOON_BOUNDS.minZ);
    expect(edge.altitude).toBe(0);
    let ceiling = { ...start };
    for (let i = 0; i < 100; i += 1) ceiling = stepBalloonFlight(ceiling, { vertical: 1 }, 0.3);
    expect(ceiling.altitude).toBe(BALLOON_BOUNDS.maxAltitude);
  });

  it('does not auto-launch on boarding and only lands when asked', () => {
    const player = makeActor();
    const companion = makeActor();
    const characters = {
      externalMotion: false,
      player,
      companion,
      actors: { girl: player, boy: companion },
      detach: vi.fn(() => { characters.externalMotion = false; }),
    };
    const island = {
      balloon: {
        group: { position: new THREE.Vector3() },
        flame: { scale: { y: 1 } },
      },
    };
    const ride = new BalloonRide(characters, island);
    ride.enter();
    expect(ride.altitude).toBe(0);
    expect(island.balloon.group.position.toArray()).toEqual([BALLOON_HOME.x, 0, BALLOON_HOME.z]);
    for (let i = 0; i < 60; i += 1) ride.update(0.1, {}, {});
    expect(ride.altitude).toBe(0);
    expect(ride.x).toBe(BALLOON_HOME.x);
    expect(ride.z).toBe(BALLOON_HOME.z);

    const up = ride.update(0.1, { x: 0, y: 0, vertical: 1 }, {});
    expect(ride.altitude).toBeCloseTo(0.6);
    expect(up.altitude).toBeCloseTo(0.6 / BALLOON_BOUNDS.maxAltitude);
    ride.update(0.1, { x: 0, y: 0, vertical: 0 }, {});
    expect(ride.altitude).toBeCloseTo(0.6);
    ride.update(0.1, { x: 0, y: -1, vertical: 0 }, {});
    expect(ride.x).toBeLessThan(BALLOON_HOME.x);
    expect(ride.z).toBeLessThan(BALLOON_HOME.z);

    ride.land();
    let completed = false;
    for (let i = 0; i < 20 && !completed; i += 1) completed = Boolean(ride.update(0.1, { x: 1, y: -1, vertical: 1 }, {}).completed);
    expect(completed).toBe(true);
    expect(ride.altitude).toBe(0);
    expect(island.balloon.group.position.toArray()).toEqual([BALLOON_HOME.x, 0, BALLOON_HOME.z]);
    expect(player.holder.position.toArray()).toEqual([-33.3, 0, 12.4]);
    expect(characters.externalMotion).toBe(false);
  });
});
