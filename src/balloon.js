import * as THREE from 'three';
import { clamp } from './worldMath.js';

export const BALLOON_HOME = Object.freeze({ x: -34, y: 0, z: 16 });
export const BALLOON_BOUNDS = Object.freeze({ minX: -78, maxX: 78, minZ: -78, maxZ: 78, maxAltitude: 33 });
export const BALLOON_SPEED = Object.freeze({ horizontal: 8, vertical: 6, landing: 6 });

// Fixed chase camera sits at (+17, +21). Movement is screen-relative so
// forward always goes into the view, and left/right feel natural on every screen.
const CAMERA_OFFSET = { x: 17, z: 21 };
const VIEW_LENGTH = Math.hypot(CAMERA_OFFSET.x, CAMERA_OFFSET.z);
const FORWARD = Object.freeze({ x: -CAMERA_OFFSET.x / VIEW_LENGTH, z: -CAMERA_OFFSET.z / VIEW_LENGTH });
const RIGHT = Object.freeze({ x: CAMERA_OFFSET.z / VIEW_LENGTH, z: -CAMERA_OFFSET.x / VIEW_LENGTH });

export function nextBalloonAltitude(current, vertical, dt, landing = false) {
  const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const altitude = Number.isFinite(current) ? current : 0;
  if (landing) return Math.max(0, altitude - step * BALLOON_SPEED.landing);
  const input = clamp(Number.isFinite(vertical) ? vertical : 0, -1, 1);
  return clamp(altitude + input * step * BALLOON_SPEED.vertical, 0, BALLOON_BOUNDS.maxAltitude);
}

export function stepBalloonFlight(state, movement = {}, dt = 0) {
  const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
  // In movement(), pressing forward gives y = -1 and right gives x = +1.
  const forward = clamp(-(Number(movement.y) || 0), -1, 1);
  const strafe = clamp(Number(movement.x) || 0, -1, 1);
  let dx = FORWARD.x * forward + RIGHT.x * strafe;
  let dz = FORWARD.z * forward + RIGHT.z * strafe;
  const length = Math.hypot(dx, dz);
  if (length > 1) { dx /= length; dz /= length; }
  return {
    x: clamp((state.x ?? BALLOON_HOME.x) + dx * BALLOON_SPEED.horizontal * step, BALLOON_BOUNDS.minX, BALLOON_BOUNDS.maxX),
    z: clamp((state.z ?? BALLOON_HOME.z) + dz * BALLOON_SPEED.horizontal * step, BALLOON_BOUNDS.minZ, BALLOON_BOUNDS.maxZ),
    altitude: nextBalloonAltitude(state.altitude ?? 0, movement.vertical ?? 0, step),
  };
}

export class BalloonRide {
  constructor(characters, island) {
    this.characters = characters;
    this.island = island;
    this.balloon = island.balloon;
    this.x = BALLOON_HOME.x;
    this.z = BALLOON_HOME.z;
    this.altitude = 0;
    this.elapsed = 0;
    this.landing = false;
    this.settings = {};
  }

  enter() {
    this.characters.externalMotion = true;
    this.x = BALLOON_HOME.x;
    this.z = BALLOON_HOME.z;
    this.altitude = 0;
    this.elapsed = 0;
    this.landing = false;
    this.balloon.flame.scale.y = 0.9;
    this.place();
    Object.values(this.characters.actors).forEach((actor) => { actor.play('ride'); actor.mixer.update(0); });
  }

  place() {
    const bob = this.altitude > 0.15 && !this.settings.reducedMotion ? Math.sin(this.elapsed * 0.8) * 0.08 : 0;
    this.balloon.group.position.set(this.x, this.altitude + bob, this.z);
    const y = this.altitude + bob + 0.25;
    this.characters.player.holder.position.set(this.x - 0.46, y, this.z);
    this.characters.companion.holder.position.set(this.x + 0.46, y, this.z);
    this.characters.player.holder.rotation.y = Math.PI;
    this.characters.companion.holder.rotation.y = Math.PI;
  }

  land() {
    if (!this.landing) this.landing = true;
    return 'lowered';
  }

  update(dt, movement = {}, settings = {}, orbit = {}) {
    this.elapsed += dt;
    this.settings = settings;
    const vertical = clamp(Number(movement.vertical) || 0, -1, 1);
    if (this.landing) {
      this.altitude = nextBalloonAltitude(this.altitude, 0, dt, true);
    } else {
      const next = stepBalloonFlight({ x: this.x, z: this.z, altitude: this.altitude }, movement, dt);
      this.x = next.x;
      this.z = next.z;
      this.altitude = next.altitude;
    }
    this.place();
    this.balloon.flame.scale.y = this.landing ? 0.55 : vertical > 0 ? 1.6 : vertical < 0 ? 0.7 : 0.9;
    Object.values(this.characters.actors).forEach((actor) => actor.mixer.update(dt));
    if (this.landing && this.altitude <= 0.1) {
      this.exit();
      return { completed: true };
    }
    // Free-look orbit around the balloon: starts at the classic (+17, +21) view
    // and drag can circle all the way around while flying.
    const baseYaw = Math.atan2(CAMERA_OFFSET.x, CAMERA_OFFSET.z);
    const basePitch = Math.atan2(1.7 - 4, VIEW_LENGTH);
    const yaw = baseYaw + (Number.isFinite(orbit.yaw) ? orbit.yaw : 0);
    const pitch = clamp(basePitch + (Number.isFinite(orbit.pitch) ? orbit.pitch : 0), -0.45, 1.2);
    const zoom = clamp(Number.isFinite(orbit.zoom) ? orbit.zoom : 1, 0.55, 1.8);
    const distance = Math.hypot(VIEW_LENGTH, 4 - 1.7) * zoom;
    const target = new THREE.Vector3(this.x, this.altitude + 4, this.z);
    const position = target.clone().add(
      new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance),
    );
    return {
      position,
      target,
      fov: 52,
      altitude: this.altitude / BALLOON_BOUNDS.maxAltitude,
    };
  }

  exit() {
    this.characters.detach();
    this.x = BALLOON_HOME.x;
    this.z = BALLOON_HOME.z;
    this.altitude = 0;
    this.elapsed = 0;
    this.landing = false;
    this.balloon.group.position.set(BALLOON_HOME.x, 0, BALLOON_HOME.z);
    this.balloon.flame.scale.y = 0.9;
    this.characters.player.holder.position.set(-33.3, 0, 12.4);
    this.characters.companion.holder.position.set(-35.5, 0, 11.8);
    this.characters.player.holder.rotation.y = 0;
    this.characters.companion.holder.rotation.y = 0;
    Object.values(this.characters.actors).forEach((actor) => actor.play('roam'));
  }
}
