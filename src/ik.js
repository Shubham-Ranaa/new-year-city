import * as THREE from 'three';
import { groundHeightAt } from './ground.js';

/**
 * Inverse kinematics for the two Rocketbox characters.
 *
 * 1. Foot planting (two-bone leg IK): the island's walkable surfaces sit at
 *    different heights (roads 0.08 m, plaza 0.105 m, dock deck 0.24 m) while
 *    the rig root stays at y = 0, so animated feet sink into the higher
 *    surfaces. After the animation mixer has posed the skeleton, each leg is
 *    solved analytically so the ankle reaches `groundHeightAt(x, z) + rest
 *    ankle clearance`. Feet that are lifted by the walk cycle already sit
 *    above the target and are never dragged down.
 * 2. Look-at (aim IK): while standing still the neck and head turn (clamped
 *    and split between the two bones) to face the partner's head.
 *
 * Every correction is applied after `mixer.update()` each frame, and both the
 * clips and IK write the same bone quaternions, so nothing accumulates.
 */

/** Rocketbox skeleton bone names (GLTFLoader replaces spaces with underscores). */
export const LEG_CHAIN_NAMES = Object.freeze([
  Object.freeze({ id: 'left', thigh: 'Bip01_L_Thigh', calf: 'Bip01_L_Calf', foot: 'Bip01_L_Foot' }),
  Object.freeze({ id: 'right', thigh: 'Bip01_R_Thigh', calf: 'Bip01_R_Calf', foot: 'Bip01_R_Foot' }),
]);
export const LOOK_BONE_NAMES = Object.freeze({ neck: 'Bip01_Neck', head: 'Bip01_Head' });

export const FOOT_IK = Object.freeze({
  maxLift: 0.26,        // deepest sink corrected (dock deck is 0.24 m above the rig origin)
  minLift: 0.004,       // ignore sub-millimetre noise
  fullWeightLift: 0.03, // lift at which the leg bends at full strength
  minClearance: 0.05,
  maxClearance: 0.16,
});

export const LOOK_IK = Object.freeze({
  maxYaw: 0.55,         // ±31.5° total head turn
  maxPitch: 0.30,       // ±17°
  neckShare: 0.42,
  headShare: 0.58,
  range: 14,            // metres; ignore a partner further away than this
  fadeIn: 3.2,
  fadeOut: 5.5,
});

const state = { enabled: true, initialized: false };

/** `?ik=off` disables both solvers at boot for same-build A/B verification. */
export function requestedIkMode(search = typeof location !== 'undefined' ? location.search : '') {
  return new URLSearchParams(search).get('ik') === 'off' ? 'off' : 'full';
}

export function isIKEnabled() {
  if (!state.initialized) {
    state.initialized = true;
    state.enabled = requestedIkMode() !== 'off';
  }
  return state.enabled;
}

export function setIKEnabled(enabled) {
  state.initialized = true;
  state.enabled = Boolean(enabled);
  return { enabled: state.enabled };
}

// --- shared scratch objects (no per-frame allocations) ----------------------
const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _solvedKnee = new THREE.Vector3();
const _cur = new THREE.Vector3();
const _want = new THREE.Vector3();
const _target = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _look = new THREE.Vector3();
const _head = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _delta = new THREE.Quaternion();
const _worldQ = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _newWorldQ = new THREE.Quaternion();
const _holderQ = new THREE.Quaternion();
const _yawQ = new THREE.Quaternion();
const _pitchQ = new THREE.Quaternion();

/** Rotate a bone by a world-space delta quaternion while keeping its local parent chain intact. */
function rotateBoneWorld(bone, deltaWorld) {
  bone.getWorldQuaternion(_worldQ);
  _newWorldQ.copy(deltaWorld).multiply(_worldQ);
  bone.parent.getWorldQuaternion(_parentQ);
  bone.quaternion.copy(_parentQ.invert().multiply(_newWorldQ));
}

/**
 * Yaw/pitch of `direction` relative to a `forward` axis, in radians.
 * Positive yaw turns toward +X for a +Z-forward rig; positive pitch looks up.
 */
export function aimAngles(forward, direction) {
  const yaw = Math.atan2(forward.z * direction.x - forward.x * direction.z, forward.x * direction.x + forward.z * direction.z);
  const pitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
  return { yaw, pitch };
}

/**
 * Analytic two-bone IK (thigh → calf → foot) in world space.
 *
 * Moves the ankle joint of `foot` to `target` (clamped to the leg's reach) by
 * rotating `thigh` and `calf`; the knee keeps its current bend plane unless a
 * `pole` direction is supplied. `weight` (0..1) slerps the result back toward
 * the animated pose. Returns the remaining ankle-to-goal distance, or null when
 * the chain is degenerate.
 */
export function solveTwoBoneIK(thigh, calf, foot, target, { weight = 1, pole = null } = {}) {
  if (weight <= 0) return null;
  const startUpper = thigh.quaternion.clone();
  const startLower = calf.quaternion.clone();

  thigh.getWorldPosition(_hip);
  calf.getWorldPosition(_knee);
  foot.getWorldPosition(_ankle);
  const l1 = _hip.distanceTo(_knee);
  const l2 = _knee.distanceTo(_ankle);
  if (!(l1 > 1e-4) || !(l2 > 1e-4)) return null;

  _dir.copy(target).sub(_hip);
  const rawDist = _dir.length();
  if (!(rawDist > 1e-5)) return null;
  _dir.divideScalar(rawDist);
  const dist = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, rawDist));
  _goal.copy(_hip).addScaledVector(_dir, dist);

  // Keep the knee bending the way it already bends unless a pole hint is given.
  if (pole) _pole.copy(pole); else _pole.copy(_knee).sub(_hip);
  _pole.addScaledVector(_dir, -_pole.dot(_dir));
  if (_pole.lengthSq() < 1e-8) {
    _pole.set(0, 0, 1).addScaledVector(_dir, -_dir.z);
    if (_pole.lengthSq() < 1e-8) _pole.set(1, 0, 0);
  }
  _pole.normalize();

  const cosBend = Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
  const bend = Math.acos(cosBend);
  _solvedKnee.copy(_hip).addScaledVector(_dir, Math.cos(bend) * l1).addScaledVector(_pole, Math.sin(bend) * l1);

  // 1) thigh: point hip → knee at the solved knee position.
  _cur.copy(_knee).sub(_hip).normalize();
  _want.copy(_solvedKnee).sub(_hip).normalize();
  _delta.setFromUnitVectors(_cur, _want);
  rotateBoneWorld(thigh, _delta);
  thigh.updateMatrixWorld(true);

  // 2) calf: point knee → ankle at the goal.
  calf.getWorldPosition(_knee);
  foot.getWorldPosition(_ankle);
  _cur.copy(_ankle).sub(_knee).normalize();
  _want.copy(_goal).sub(_knee).normalize();
  _delta.setFromUnitVectors(_cur, _want);
  rotateBoneWorld(calf, _delta);

  if (weight < 1) {
    thigh.quaternion.slerpQuaternions(startUpper, thigh.quaternion.clone(), weight);
    calf.quaternion.slerpQuaternions(startLower, calf.quaternion.clone(), weight);
  }
  thigh.updateMatrixWorld(true);
  foot.getWorldPosition(_ankle);
  return _ankle.distanceTo(_goal);
}

/** Turn `actor`'s neck and head toward a world-space `target` with a clamped, split aim. */
export function applyLookAt(actor, target, weight) {
  if (weight <= 0.01) return 0;
  const neck = actor.ikNeck;
  const head = actor.ikHead;
  if (!head) return 0;

  head.getWorldPosition(_head);
  actor.holder.getWorldQuaternion(_holderQ);
  _forward.set(0, 0, 1).applyQuaternion(_holderQ);
  _look.copy(target).sub(_head);
  if (_look.lengthSq() < 1e-4) return 0;

  const { yaw, pitch } = aimAngles(_forward, _look);
  const totalYaw = Math.max(-LOOK_IK.maxYaw, Math.min(LOOK_IK.maxYaw, yaw)) * weight;
  const totalPitch = Math.max(-LOOK_IK.maxPitch, Math.min(LOOK_IK.maxPitch, pitch)) * weight;
  // Right-hand side of a +Z-forward character in a right-handed frame.
  _right.set(-1, 0, 0).applyQuaternion(_holderQ);

  if (neck) {
    _yawQ.setFromAxisAngle(_up, totalYaw * LOOK_IK.neckShare);
    _pitchQ.setFromAxisAngle(_right, totalPitch * LOOK_IK.neckShare);
    _delta.copy(_pitchQ).multiply(_yawQ);
    rotateBoneWorld(neck, _delta);
    neck.updateMatrixWorld(true);
    _yawQ.setFromAxisAngle(_up, totalYaw * LOOK_IK.headShare);
    _pitchQ.setFromAxisAngle(_right, totalPitch * LOOK_IK.headShare);
    _delta.copy(_pitchQ).multiply(_yawQ);
    rotateBoneWorld(head, _delta);
  } else {
    _yawQ.setFromAxisAngle(_up, totalYaw);
    _pitchQ.setFromAxisAngle(_right, totalPitch);
    _delta.copy(_pitchQ).multiply(_yawQ);
    rotateBoneWorld(head, _delta);
  }
  head.updateMatrixWorld(true);
  return weight;
}

const LOOK_IDLE_POSES = new Set(['roam', 'idle', 'idle_look_around', 'idle_breathe', 'talk', 'wave', 'dance', 'sit_chair_idle']);

export class IslandIK {
  constructor(characters, { ground = groundHeightAt } = {}) {
    this.characters = characters;
    this.ground = ground;
    this.actors = Object.values(characters.actors);
    this.frames = 0;
    for (const actor of this.actors) {
      actor.ikLegs = [];
      for (const def of LEG_CHAIN_NAMES) {
        const thigh = actor.model.getObjectByName(def.thigh);
        const calf = actor.model.getObjectByName(def.calf);
        const foot = actor.model.getObjectByName(def.foot);
        if (thigh && calf && foot) actor.ikLegs.push({ def, thigh, calf, foot });
      }
      actor.ikNeck = actor.model.getObjectByName(LOOK_BONE_NAMES.neck) ?? null;
      actor.ikHead = actor.model.getObjectByName(LOOK_BONE_NAMES.head) ?? null;
      const clearance = Number.isFinite(actor.ankleClearance) ? actor.ankleClearance : 0.09;
      actor.ikClearance = Math.min(FOOT_IK.maxClearance, Math.max(FOOT_IK.minClearance, clearance));
      actor.ikLookWeight = 0;
      actor.ikLift = 0;
      actor.ikFeetCorrected = 0;
    }
  }

  /** Run after CharacterController.update() has advanced the mixers. */
  update(dt) {
    if (!isIKEnabled() || !(dt > 0)) {
      for (const actor of this.actors) { actor.ikLift = 0; actor.ikFeetCorrected = 0; actor.ikLookWeight = 0; }
      return this.diagnostics();
    }
    if (this.characters.externalMotion) {
      for (const actor of this.actors) { actor.ikLift = 0; actor.ikFeetCorrected = 0; actor.ikLookWeight = 0; }
      return this.diagnostics();
    }
    this.frames += 1;
    const player = this.characters.player;

    // 1) Foot planting on raised walkable surfaces (roads, plaza, dock deck).
    const grounded = !this.characters.wading && player.holder.position.y > -0.05;
    for (const actor of this.actors) {
      let maxLift = 0;
      let corrected = 0;
      const actorGrounded = grounded && actor.holder.position.y > -0.05 && actor.pose !== 'swim' && actor.pose !== 'sit_chair_idle';
      if (actorGrounded) {
        for (const leg of actor.ikLegs) {
          leg.foot.getWorldPosition(_ankle);
          const targetY = this.ground(_ankle.x, _ankle.z) + actor.ikClearance;
          const lift = targetY - _ankle.y;
          if (lift > FOOT_IK.minLift) {
            const clamped = Math.min(FOOT_IK.maxLift, lift);
            _target.set(_ankle.x, _ankle.y + clamped, _ankle.z);
            const weight = Math.min(1, clamped / FOOT_IK.fullWeightLift);
            solveTwoBoneIK(leg.thigh, leg.calf, leg.foot, _target, { weight });
            maxLift = Math.max(maxLift, clamped);
            corrected += 1;
          }
        }
      }
      actor.ikLift = maxLift;
      actor.ikFeetCorrected = corrected;
    }

    // 2) Look-at: idle characters share a glance with their partner.
    for (const actor of this.actors) {
      const partner = actor === player ? this.characters.companion : player;
      if (!partner) continue;
      const dx = partner.holder.position.x - actor.holder.position.x;
      const dz = partner.holder.position.z - actor.holder.position.z;
      const distance = Math.hypot(dx, dz);
      const wantLook = LOOK_IDLE_POSES.has(actor.pose) && distance < LOOK_IK.range && actor.holder.visible !== false && grounded ? 1 : 0;
      const rate = wantLook > actor.ikLookWeight ? LOOK_IK.fadeIn : LOOK_IK.fadeOut;
      actor.ikLookWeight += (wantLook - actor.ikLookWeight) * Math.min(1, dt * rate);
      if (actor.ikLookWeight > 0.01) {
        if (partner.ikHead) partner.ikHead.getWorldPosition(_target);
        else _target.set(partner.holder.position.x, partner.holder.position.y + 1.55, partner.holder.position.z);
        applyLookAt(actor, _target, actor.ikLookWeight);
      }
    }
    return this.diagnostics();
  }

  diagnostics() {
    return {
      enabled: isIKEnabled(),
      frames: this.frames,
      maxLift: FOOT_IK.maxLift,
      actors: Object.fromEntries(this.actors.map((actor) => [actor.id, {
        legs: actor.ikLegs?.length ?? 0,
        hasLookBones: Boolean(actor.ikHead),
        clearance: +(actor.ikClearance ?? 0).toFixed(3),
        lift: +(actor.ikLift ?? 0).toFixed(3),
        feetCorrected: actor.ikFeetCorrected ?? 0,
        lookAt: +(actor.ikLookWeight ?? 0).toFixed(2),
      }])),
    };
  }
}
