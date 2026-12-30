import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { UNIT_GEOMETRY, createChamferBoxGeometry, instanceStatic } from '../../src/instancing.js';

function triangleCount(geometry) {
  return geometry.index ? geometry.index.count / 3 : geometry.getAttribute('position').count / 3;
}

function signedVolume(geometry) {
  const pos = geometry.getAttribute('position');
  let volume = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    volume += a.dot(b.clone().cross(c)) / 6;
  }
  return volume;
}

describe('high-poly detail primitives', () => {
  it('builds a closed chamfered unit box with outward faces', () => {
    const geometry = createChamferBoxGeometry(0.06);
    expect(triangleCount(geometry)).toBe(44);
    expect(triangleCount(geometry)).toBeGreaterThan(triangleCount(UNIT_GEOMETRY.box()));

    geometry.computeBoundingBox();
    for (const axis of ['x', 'y', 'z']) {
      expect(geometry.boundingBox.min[axis]).toBeCloseTo(-0.5, 5);
      expect(geometry.boundingBox.max[axis]).toBeCloseTo(0.5, 5);
    }

    const pos = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const centroid = new THREE.Vector3();
    const vertex = new THREE.Vector3();
    const stored = new THREE.Vector3();
    const directions = new Set();
    for (let i = 0; i < pos.count; i += 1) {
      centroid.add(vertex.fromBufferAttribute(pos, i));
      stored.fromBufferAttribute(normal, i);
      // Every stored normal must be unit length and face away from the cube centre.
      expect(stored.length()).toBeCloseTo(1, 4);
      expect(stored.dot(vertex)).toBeGreaterThan(0);
    }
    for (let i = 0; i < pos.count; i += 3) {
      centroid.set(0, 0, 0);
      for (let k = 0; k < 3; k += 1) centroid.add(vertex.fromBufferAttribute(pos, i + k));
      centroid.divideScalar(3);
      stored.fromBufferAttribute(normal, i);
      expect(stored.dot(centroid)).toBeGreaterThan(0);
      directions.add(`${stored.x.toFixed(2)},${stored.y.toFixed(2)},${stored.z.toFixed(2)}`);
    }
    // 6 flat face normals + 12 chamfer planes + 8 corner planes.
    expect(directions.size).toBeGreaterThanOrEqual(18);
    // Winding is outward, so the signed volume is positive and close to a cube.
    const volume = signedVolume(geometry);
    expect(volume).toBeGreaterThan(0.9);
    expect(volume).toBeLessThan(1.01);
  });

  it('caches chamfer boxes and torus rings as shared unit primitives', () => {
    expect(UNIT_GEOMETRY.chamferBox()).toBe(UNIT_GEOMETRY.chamferBox());
    expect(UNIT_GEOMETRY.chamferBox().userData.instancingPrimitive).toBe(true);

    const ring = UNIT_GEOMETRY.torus(0.05, 6, 20);
    expect(UNIT_GEOMETRY.torus(0.05, 6, 20)).toBe(ring);
    expect(UNIT_GEOMETRY.torus(0.2, 6, 20)).not.toBe(ring);
    expect(UNIT_GEOMETRY.torus(0.05, 8, 20)).not.toBe(ring);
    expect(UNIT_GEOMETRY.torus(0.05, 6, 32)).not.toBe(ring);
    // A unit-radius torus with tube ratio r spans 1 + r on every axis.
    ring.computeBoundingBox();
    expect(ring.boundingBox.max.x).toBeCloseTo(1.05, 4);
    // The 6-sided tube is inscribed in the tube circle, so its thickness sits
    // just under the nominal tube ratio.
    expect(ring.boundingBox.max.z).toBeGreaterThan(0.03);
    expect(ring.boundingBox.max.z).toBeLessThan(0.0501);
    expect(triangleCount(ring)).toBe(6 * 20 * 2);
    // Ratios are clamped to keep degenerate tubes out of the cache.
    expect(UNIT_GEOMETRY.torus(0.0001, 6, 20)).toBe(UNIT_GEOMETRY.torus(0.02, 6, 20));
  });

  it('collapses chamfered and ringed detail meshes into instanced batches', () => {
    const stone = new THREE.MeshStandardMaterial({ color: '#d4c4a4' });
    const gold = new THREE.MeshStandardMaterial({ color: '#d9b779', metalness: 0.4 });
    const root = new THREE.Group();
    for (let i = 0; i < 3; i += 1) {
      const trim = new THREE.Mesh(UNIT_GEOMETRY.chamferBox(), stone);
      trim.position.set(i * 2, 0.5, 0);
      trim.scale.set(1.2, 0.3, 1.2);
      root.add(trim);
    }
    for (let i = 0; i < 2; i += 1) {
      const ring = new THREE.Mesh(UNIT_GEOMETRY.torus(0.05, 6, 20), gold);
      ring.position.set(0, 3 + i, 0);
      ring.scale.setScalar(2.3);
      ring.rotation.x = Math.PI / 2;
      root.add(ring);
    }
    const result = instanceStatic(root);
    expect(result).toMatchObject({ batches: 2, instances: 5, collapsedMeshes: 5 });
    const batches = root.children.filter((child) => child.isInstancedMesh);
    expect(batches).toHaveLength(2);
    expect(batches.map((batch) => batch.count).sort()).toEqual([2, 3]);
    expect(batches.find((batch) => batch.count === 3).geometry).toBe(UNIT_GEOMETRY.chamferBox());
    expect(batches.find((batch) => batch.count === 2).geometry).toBe(UNIT_GEOMETRY.torus(0.05, 6, 20));
  });

  it('keeps every detail primitive compatible with flat-shaded normals', () => {
    // Chamfer faces must not be smoothed into the neighbouring flat faces:
    // each triangle owns its vertices (non-indexed) with a distinct normal.
    const geometry = createChamferBoxGeometry();
    expect(geometry.index).toBe(null);
    expect(geometry.getAttribute('position').count).toBe(132);
    expect(geometry.getAttribute('normal').count).toBe(132);
    const pos = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const a = new THREE.Vector3().fromBufferAttribute(pos, 0);
    const b = new THREE.Vector3().fromBufferAttribute(pos, 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, 2);
    const faceNormal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const stored = new THREE.Vector3().fromBufferAttribute(normal, 0);
    expect(stored.dot(faceNormal)).toBeCloseTo(1, 4);
  });
});
