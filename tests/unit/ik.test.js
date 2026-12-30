import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import {
  solveTwoBoneIK,
  aimAngles,
  requestedIkMode,
  setIKEnabled,
  isIKEnabled,
  LEG_CHAIN_NAMES,
  LOOK_BONE_NAMES,
  FOOT_IK,
  LOOK_IK,
} from '../../src/ik.js';
import { groundHeightAt, GROUND_HEIGHTS } from '../../src/ground.js';

afterEach(() => setIKEnabled(true));

/** Straight synthetic leg: hip at (0, 1, 0), knee at (0, 0.55, 0), ankle at (0, 0.1, 0). */
function makeLeg() {
  const root = new THREE.Group();
  root.position.set(0, 1, 0);
  const thigh = new THREE.Bone();
  root.add(thigh);
  const calf = new THREE.Bone();
  calf.position.set(0, -0.45, 0);
  thigh.add(calf);
  const foot = new THREE.Bone();
  foot.position.set(0, -0.45, 0);
  calf.add(foot);
  root.updateMatrixWorld(true);
  return { root, thigh, calf, foot };
}

function worldPos(object) {
  return object.getWorldPosition(new THREE.Vector3());
}

describe('inverse kinematics', () => {
  it('mounts an analytic two-bone leg IK that reaches a target without changing bone lengths', () => {
    const { thigh, calf, foot } = makeLeg();
    // 0.849 m from the hip joint: inside the 0.9 m reach of the two 0.45 m bones.
    const target = new THREE.Vector3(0, 0.18, 0.22);
    const before = worldPos(foot);

    const error = solveTwoBoneIK(thigh, calf, foot, target);

    const hip = worldPos(thigh);
    const knee = worldPos(calf);
    const ankle = worldPos(foot);
    expect(error).toBeGreaterThanOrEqual(0);
    expect(error).toBeLessThan(1e-3);
    expect(ankle.distanceTo(target)).toBeLessThan(1e-3);
    expect(ankle.distanceTo(before)).toBeGreaterThan(0.2);
    // Rigid bones: segment lengths are preserved exactly.
    expect(hip.distanceTo(knee)).toBeCloseTo(0.45, 4);
    expect(knee.distanceTo(ankle)).toBeCloseTo(0.45, 4);
  });

  it('leaves the animated pose untouched at weight 0 and blends at partial weight', () => {
    const { thigh, calf, foot } = makeLeg();
    const originalUpper = thigh.quaternion.clone();
    const originalLower = calf.quaternion.clone();
    const target = new THREE.Vector3(0, 0.18, 0.22);

    expect(solveTwoBoneIK(thigh, calf, foot, target, { weight: 0 })).toBe(null);
    expect(thigh.quaternion.equals(originalUpper)).toBe(true);
    expect(calf.quaternion.equals(originalLower)).toBe(true);

    const start = worldPos(foot);
    solveTwoBoneIK(thigh, calf, foot, target, { weight: 0.5 });
    const half = worldPos(foot);
    const halfProgress = start.distanceTo(half);
    expect(halfProgress).toBeGreaterThan(0.05);
    expect(half.distanceTo(target)).toBeGreaterThan(0.02);

    solveTwoBoneIK(thigh, calf, foot, target, { weight: 1 });
    expect(worldPos(foot).distanceTo(target)).toBeLessThan(1e-3);
    expect(halfProgress).toBeLessThan(start.distanceTo(target));
  });

  it('clamps an unreachable target to the leg reach without producing NaNs', () => {
    const { thigh, calf, foot } = makeLeg();
    const error = solveTwoBoneIK(thigh, calf, foot, new THREE.Vector3(0, 6, 0));
    expect(error).not.toBe(null);
    expect(Number.isFinite(error)).toBe(true);
    const hip = worldPos(thigh);
    const ankle = worldPos(foot);
    expect(hip.distanceTo(ankle)).toBeLessThan(0.9);
    expect(hip.distanceTo(ankle)).toBeGreaterThan(0.85);
    for (const bone of [thigh, calf]) {
      expect(bone.quaternion.toArray().every((value) => Number.isFinite(value))).toBe(true);
      expect(bone.quaternion.length()).toBeCloseTo(1, 4);
    }
  });

  it('computes look-at yaw/pitch with the right signs for a +Z-forward rig', () => {
    const forward = new THREE.Vector3(0, 0, 1);
    expect(aimAngles(forward, new THREE.Vector3(1, 0, 1)).yaw).toBeCloseTo(Math.PI / 4, 5);
    expect(aimAngles(forward, new THREE.Vector3(-1, 0, 1)).yaw).toBeCloseTo(-Math.PI / 4, 5);
    expect(Math.abs(aimAngles(forward, new THREE.Vector3(0, 0, -1)).yaw)).toBeCloseTo(Math.PI, 5);
    expect(aimAngles(forward, new THREE.Vector3(0, 1, 1)).pitch).toBeCloseTo(Math.PI / 4, 5);
    expect(aimAngles(forward, new THREE.Vector3(0, -1, 1)).pitch).toBeCloseTo(-Math.PI / 4, 5);
    expect(aimAngles(forward, new THREE.Vector3(0, 0, 1)).yaw).toBeCloseTo(0, 6);
    // Head aim stays inside the natural neck range.
    expect(LOOK_IK.maxYaw).toBeLessThan(0.7);
    expect(LOOK_IK.maxPitch).toBeLessThan(0.4);
    expect(LOOK_IK.neckShare + LOOK_IK.headShare).toBeCloseTo(1, 6);
  });

  it('resolves the Rocketbox bone names used by the loaded rigs', () => {
    expect(LEG_CHAIN_NAMES.map((leg) => leg.thigh)).toEqual(['Bip01_L_Thigh', 'Bip01_R_Thigh']);
    expect(LEG_CHAIN_NAMES.map((leg) => leg.foot)).toEqual(['Bip01_L_Foot', 'Bip01_R_Foot']);
    expect(LOOK_BONE_NAMES).toEqual({ neck: 'Bip01_Neck', head: 'Bip01_Head' });
  });

  it('reports the walkable surface height for every island ring and the dock', () => {
    // Plaza (spawn side), approach road, town road, ring road, lawn, beach, shallows.
    expect(groundHeightAt(0, 2)).toBe(GROUND_HEIGHTS.plaza);
    expect(groundHeightAt(10, 2)).toBe(GROUND_HEIGHTS.plaza);
    expect(groundHeightAt(0, 38)).toBe(GROUND_HEIGHTS.road);
    expect(groundHeightAt(30, -7)).toBe(GROUND_HEIGHTS.townRoad);
    expect(groundHeightAt(40, 0)).toBe(GROUND_HEIGHTS.ringRoad);
    expect(groundHeightAt(60, 0)).toBe(GROUND_HEIGHTS.lawn);
    expect(groundHeightAt(103, 0)).toBe(GROUND_HEIGHTS.beach);
    expect(groundHeightAt(150, 0)).toBe(GROUND_HEIGHTS.shallows);
    // The timber dock deck sits above the lawn and approach road.
    expect(groundHeightAt(0.5, 95)).toBe(GROUND_HEIGHTS.dock);
    expect(groundHeightAt(0.5, 95)).toBeGreaterThan(groundHeightAt(0, 60));
    // Foot IK can fully correct the deepest walkable step (the dock).
    expect(FOOT_IK.maxLift).toBeGreaterThanOrEqual(GROUND_HEIGHTS.dock);
  });

  it('supports the ?ik=off A/B switch at runtime', () => {
    expect(requestedIkMode('?ik=off')).toBe('off');
    expect(requestedIkMode('?water=legacy&ik=off')).toBe('off');
    expect(requestedIkMode('')).toBe('full');
    expect(requestedIkMode('?ik=on')).toBe('full');
    setIKEnabled(false);
    expect(isIKEnabled()).toBe(false);
    setIKEnabled(true);
    expect(isIKEnabled()).toBe(true);
  });
});
