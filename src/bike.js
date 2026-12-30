import * as THREE from 'three';
import { clamp, moveCircle } from './worldMath.js';

export const BIKE_HOME = Object.freeze({ x: 0, z: 46, heading: 0 });
// Height of the inner cobbled road the bicycle waits on.
const ROAD_Y = 0.085;
export const BIKE_LIMITS = Object.freeze({
  wheelbase: 1.08,
  wheelRadius: 0.34,
  maxSpeed: 9.2,
  maxReverse: 1.7,
  accel: 3.4,
  reverseAccel: 1.6,
  brake: 7,
  rolling: 0.24,
  drag: 0.024,
  maxSteer: 0.52,
  maxLateralAccel: 4.6,
  gravity: 9.81,
  maxLean: 0.62,
});

export function createBikeState(overrides = {}) {
  return {
    x: BIKE_HOME.x,
    z: BIKE_HOME.z,
    heading: BIKE_HOME.heading,
    speed: 0,
    steer: 0,
    lean: 0,
    wheelSpin: 0,
    ...overrides,
  };
}

const moveToward = (value, target, maxDelta) => value + clamp(target - value, -maxDelta, maxDelta);

/**
 * Real bicycle dynamics, integrated for one frame.
 * - Kinematic bicycle model: yaw rate = v * tan(steer) / wheelbase
 * - Two-wheeler lean balances the centripetal acceleration: tan(lean) = v * yawRate / g
 * - Pedalling force, braking, rolling resistance, aerodynamic drag and slope gravity.
 * movement: { x: -1 left .. +1 right, y: -1 pedal .. +1 brake/reverse } (same as Controls).
 */
export function stepBike(state, movement = {}, dt = 0, options = {}) {
  const h = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  const base = {
    x: Number.isFinite(state?.x) ? state.x : BIKE_HOME.x,
    z: Number.isFinite(state?.z) ? state.z : BIKE_HOME.z,
    heading: Number.isFinite(state?.heading) ? state.heading : BIKE_HOME.heading,
    speed: clamp(Number.isFinite(state?.speed) ? state.speed : 0, -BIKE_LIMITS.maxReverse, BIKE_LIMITS.maxSpeed),
    steer: clamp(Number.isFinite(state?.steer) ? state.steer : 0, -BIKE_LIMITS.maxSteer, BIKE_LIMITS.maxSteer),
    lean: clamp(Number.isFinite(state?.lean) ? state.lean : 0, -BIKE_LIMITS.maxLean, BIKE_LIMITS.maxLean),
    wheelSpin: Number.isFinite(state?.wheelSpin) ? state.wheelSpin : 0,
  };
  if (h === 0) return base;

  const pedal = clamp(-(Number(movement.y) || 0), -1, 1);
  const steerInput = clamp(-(Number(movement.x) || 0), -1, 1);
  const slope = Number.isFinite(options.slope) ? options.slope : 0;

  // A real rider cannot turn the bars as sharply at speed without sliding out.
  const maxSteerHere = Math.min(
    BIKE_LIMITS.maxSteer,
    Math.atan((BIKE_LIMITS.wheelbase * BIKE_LIMITS.maxLateralAccel) / Math.max(base.speed * base.speed, 0.25)),
  );
  const steer = moveToward(base.steer, steerInput * maxSteerHere, (steerInput === 0 ? 5.5 : 4.2) * h);

  let acceleration = 0;
  if (pedal > 0) acceleration += BIKE_LIMITS.accel * pedal;
  else if (pedal < 0) {
    if (base.speed > 0.2) acceleration -= BIKE_LIMITS.brake * -pedal;
    else acceleration -= BIKE_LIMITS.reverseAccel * -pedal;
  }
  acceleration -= BIKE_LIMITS.gravity * Math.sin(slope);

  let speed = base.speed + acceleration * h;
  const resistance = (BIKE_LIMITS.rolling + BIKE_LIMITS.drag * speed * speed) * h;
  if (Math.abs(speed) <= resistance) speed = 0;
  else speed -= Math.sign(speed) * resistance;
  speed = clamp(speed, -BIKE_LIMITS.maxReverse, BIKE_LIMITS.maxSpeed);

  const yawRate = (speed * Math.tan(steer)) / BIKE_LIMITS.wheelbase;
  const heading = base.heading + yawRate * h;
  const targetLean = clamp(-Math.atan2(speed * yawRate, BIKE_LIMITS.gravity), -BIKE_LIMITS.maxLean, BIKE_LIMITS.maxLean);
  const lean = base.lean + (targetLean - base.lean) * Math.min(1, h * 7);

  const travel = speed * h;
  const desired = { x: base.x + Math.sin(heading) * travel, z: base.z + Math.cos(heading) * travel };
  const position = moveCircle({ x: base.x, z: base.z }, desired, 0.5, {
    colliders: options.colliders ?? [],
    islandRadius: options.islandRadius ?? 90,
    dock: { x: 0, width: 0, zMin: 1, zMax: 0 },
  });
  const expected = Math.abs(travel);
  const moved = Math.hypot(position.x - base.x, position.z - base.z);
  if (expected > 1e-6) {
    if (moved < expected * 0.35) speed *= 0.15;
    else if (moved < expected * 0.85) speed *= 0.55;
  }
  const wheelSpin = base.wheelSpin + (speed / BIKE_LIMITS.wheelRadius) * h;

  return { x: position.x, z: position.z, heading, speed, steer, lean, wheelSpin };
}

/** Procedural bicycle built from primitives, with steering fork, spinning wheels and crank. */
export function createBikeModel() {
  const root = new THREE.Group();
  root.name = 'our-bicycle';
  const yaw = new THREE.Group();
  root.add(yaw);
  const lean = new THREE.Group();
  yaw.add(lean);

  const frameMat = new THREE.MeshStandardMaterial({ color: '#d98f62', metalness: 0.35, roughness: 0.45 });
  const creamMat = new THREE.MeshStandardMaterial({ color: '#f2e1c2', metalness: 0.1, roughness: 0.65 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#26343c', metalness: 0.55, roughness: 0.5 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#ccd6da', metalness: 0.85, roughness: 0.28 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: '#182026', roughness: 0.92 });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#5b3a2e', roughness: 0.78 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#ffe2ab', emissive: '#ffc47e', emissiveIntensity: 2.4, roughness: 0.3 });

  const tube = (parent, from, to, radius, mat) => {
    const direction = new THREE.Vector3().subVectors(to, from);
    const length = direction.length();
    const object = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), mat);
    object.position.copy(from).addScaledVector(direction, 0.5);
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  };
  const box = (parent, width, height, depth, mat, x, y, z) => {
    const object = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  };

  const R = BIKE_LIMITS.wheelRadius;
  const makeWheel = (parent, z) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, R, z);
    parent.add(pivot);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(R, 0.036, 8, 24), rubberMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    pivot.add(tire);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.062, 0.014, 6, 20), chromeMat);
    rim.rotation.y = Math.PI / 2;
    pivot.add(rim);
    for (let i = 0; i < 6; i += 1) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, (R - 0.06) * 2, 5), chromeMat);
      spoke.rotation.x = (i / 6) * Math.PI;
      pivot.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10), darkMat);
    hub.rotation.z = Math.PI / 2;
    pivot.add(hub);
    return pivot;
  };

  // Rear wheel + rear rack for a passenger.
  const rearWheel = makeWheel(lean, -0.54);
  const bb = new THREE.Vector3(0, 0.3, -0.06);
  const seatTop = new THREE.Vector3(0, 0.8, -0.27);
  const headBottom = new THREE.Vector3(0, 0.72, 0.42);
  const headTop = new THREE.Vector3(0, 0.98, 0.36);
  tube(lean, bb, seatTop, 0.025, frameMat);
  tube(lean, bb, headBottom, 0.028, frameMat);
  tube(lean, seatTop.clone().lerp(bb, 0.14), headTop.clone().lerp(headBottom, 0.28), 0.024, frameMat);
  tube(lean, headBottom, headTop, 0.032, creamMat);
  tube(lean, new THREE.Vector3(-0.055, R, -0.54), new THREE.Vector3(-0.02, 0.62, -0.26), 0.014, frameMat);
  tube(lean, new THREE.Vector3(0.055, R, -0.54), new THREE.Vector3(0.02, 0.62, -0.26), 0.014, frameMat);
  tube(lean, new THREE.Vector3(-0.055, R, -0.54), bb, 0.016, frameMat);
  tube(lean, new THREE.Vector3(0.055, R, -0.54), bb, 0.016, frameMat);

  // Saddle + seat post.
  tube(lean, seatTop, new THREE.Vector3(0, 0.86, -0.29), 0.018, chromeMat);
  const saddle = box(lean, 0.16, 0.058, 0.34, seatMat, 0, 0.875, -0.3);
  saddle.rotation.x = -0.05;
  box(lean, 0.21, 0.03, 0.38, darkMat, 0, 0.73, -0.62);
  for (const side of [-0.09, 0.09]) {
    tube(lean, new THREE.Vector3(side, 0.72, -0.74), new THREE.Vector3(side * 0.7, 0.66, -0.28), 0.012, darkMat);
    tube(lean, new THREE.Vector3(side, 0.72, -0.44), new THREE.Vector3(side, R, -0.54), 0.012, darkMat);
  }

  // Front fork + handlebar + basket all steer together.
  const fork = new THREE.Group();
  fork.position.set(0, 0.9, 0.43);
  lean.add(fork);
  const frontWheel = makeWheel(fork, 0.11);
  frontWheel.position.y = R - fork.position.y;
  for (const side of [-0.055, 0.055]) {
    tube(fork, new THREE.Vector3(side, -0.02, 0.0), new THREE.Vector3(side, R - 0.9, 0.11), 0.016, frameMat);
  }
  tube(fork, new THREE.Vector3(0, 0.02, 0.0), new THREE.Vector3(0, 0.14, 0.02), 0.02, chromeMat);
  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 8), chromeMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.15, 0.03);
  handlebar.castShadow = true;
  fork.add(handlebar);
  for (const side of [-0.29, 0.29]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 8), seatMat);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(side, 0.15, 0.03);
    grip.castShadow = true;
    fork.add(grip);
  }
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), new THREE.MeshStandardMaterial({ color: '#e6c27b', metalness: 0.75, roughness: 0.25 }));
  bell.position.set(0.16, 0.19, 0.04);
  fork.add(bell);
  // Cute woven basket with a New Year sparkle and a warm little lamp.
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.2, 10, 1, true), creamMat);
  basket.material.side = THREE.DoubleSide;
  basket.position.set(0, -0.06, 0.2);
  basket.castShadow = true;
  fork.add(basket);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), lampMat);
  lamp.position.set(0, -0.1, 0.38);
  fork.add(lamp);

  // Chainring + pedals spin with the rear wheel drivetrain.
  const crank = new THREE.Group();
  crank.position.copy(bb);
  lean.add(crank);
  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.018, 20), chromeMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.06;
  crank.add(chainring);
  for (const side of [-1, 1]) {
    const arm = box(crank, 0.03, 0.25, 0.035, darkMat, side * 0.075, 0, 0);
    arm.position.y = side * 0.085;
    const pedal = box(crank, 0.11, 0.03, 0.075, seatMat, side * 0.13, side * 0.19, 0);
    pedal.castShadow = true;
  }
  tube(lean, new THREE.Vector3(0.06, 0.3, -0.06), new THREE.Vector3(0.065, R, -0.54), 0.008, darkMat);
  tube(lean, new THREE.Vector3(0.06, 0.3, -0.06), new THREE.Vector3(0.065, 0.62, -0.12), 0.008, darkMat);

  // Soft shadow-catcher blob under the bike.
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 20),
    new THREE.MeshBasicMaterial({ color: '#04101a', transparent: true, opacity: 0.22, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.scale.set(0.62, 1.32, 1);
  blob.position.set(0, 0.028, -0.02);
  blob.userData.excludeInstancing = true;
  root.add(blob);

  return { root, yaw, lean, fork, wheels: [rearWheel, frontWheel], crank };
}

export class BikeRide {
  constructor(characters, island) {
    this.characters = characters;
    this.island = island;
    this.model = createBikeModel();
    this.group = this.model.root;
    this.yawRig = this.model.yaw;
    this.leanRig = this.model.lean;
    this.fork = this.model.fork;
    this.wheels = this.model.wheels;
    this.crank = this.model.crank;
    (island.root ?? island.scene)?.add(this.group);
    this.state = createBikeState();
    this.elapsed = 0;
    this.settings = {};
    this.holderParents = null;
    this.park();
  }

  park() {
    const home = this.island?.root ?? this.island?.scene;
    if (home && this.group.parent !== home) home.add(this.group);
    this.group.position.set(BIKE_HOME.x, ROAD_Y, BIKE_HOME.z);
    this.yawRig.rotation.y = BIKE_HOME.heading;
    this.leanRig.rotation.z = 0;
    this.fork.rotation.y = 0;
    this.wheels.forEach((wheel) => { wheel.rotation.x = 0; });
    this.crank.rotation.x = 0;
  }

  enter() {
    this.characters.externalMotion = true;
    this.state = createBikeState();
    this.elapsed = 0;
    const player = this.characters.player;
    const companion = this.characters.companion;
    const holders = [player.holder, companion.holder];
    this.holderParents = holders.map((holder) => holder.parent ?? null);
    this.leanRig.add(player.holder);
    this.leanRig.add(companion.holder);
    player.holder.position.set(0, 0.38, -0.06);
    player.holder.rotation.set(0, 0, 0);
    companion.holder.position.set(0, 0.74, -0.64);
    companion.holder.rotation.set(0, 0, 0);
    player.play('ride');
    companion.play('ride');
    Object.values(this.characters.actors).forEach((actor) => { actor.model?.rotation.set(0, 0, 0); actor.mixer.update(0); });
    this.place();
  }

  place() {
    const state = this.state;
    this.group.position.set(state.x, ROAD_Y, state.z);
    this.yawRig.rotation.y = state.heading;
    this.leanRig.rotation.z = state.lean;
    this.fork.rotation.y = state.steer;
    this.wheels.forEach((wheel) => { wheel.rotation.x = state.wheelSpin; });
    this.crank.rotation.x = state.wheelSpin * 0.55;
  }

  update(dt, movement = {}, settings = {}, orbit = {}) {
    this.elapsed += dt;
    this.settings = settings;
    this.state = stepBike(this.state, movement, dt, { colliders: this.island?.colliders ?? [], islandRadius: 97 });
    this.place();
    Object.values(this.characters.actors).forEach((actor) => actor.mixer.update(dt));

    const state = this.state;
    const target = new THREE.Vector3(state.x, 1.12, state.z);
    const yaw = state.heading + Math.PI + (Number.isFinite(orbit.yaw) ? orbit.yaw : 0);
    const pitch = clamp(0.34 + (Number.isFinite(orbit.pitch) ? orbit.pitch : 0), -0.35, 1.2);
    const zoom = clamp(Number.isFinite(orbit.zoom) ? orbit.zoom : 1, 0.55, 1.8);
    const distance = 6.8 * zoom;
    const position = target.clone().add(
      new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance),
    );
    return { position, target, fov: 56, speed: state.speed, lean: state.lean, heading: state.heading };
  }

  exit() {
    this.characters.detach?.();
    const holders = [this.characters.player?.holder, this.characters.companion?.holder];
    holders.forEach((holder, index) => {
      if (!holder) return;
      const parent = this.holderParents?.[index] ?? this.island?.root ?? null;
      if (parent) parent.add(holder);
      holder.rotation?.set(0, 0, 0);
    });
    this.characters.player?.holder.position.set(BIKE_HOME.x + 1.1, 0, BIKE_HOME.z - 4);
    this.characters.companion?.holder.position.set(BIKE_HOME.x - 0.6, 0, BIKE_HOME.z - 3.2);
    if (this.characters.player?.holder.rotation) this.characters.player.holder.rotation.y = 0;
    if (this.characters.companion?.holder.rotation) this.characters.companion.holder.rotation.y = 0;
    this.characters.player?.play('roam');
    this.characters.companion?.play('roam');
    this.state = createBikeState();
    this.holderParents = null;
    this.park();
  }
}
