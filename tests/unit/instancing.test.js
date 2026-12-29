import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { UNIT_GEOMETRY, instanceStatic, renderableStats, cachedPrimitiveCount } from '../../src/instancing.js';

function primitiveMesh(material, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const object = new THREE.Mesh(UNIT_GEOMETRY.box(), material);
  object.position.fromArray(position);
  object.rotation.fromArray(rotation);
  object.scale.fromArray(scale);
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

function expectMatrixClose(actual, expected) {
  for (let index = 0; index < 16; index += 1) expect(actual.elements[index]).toBeCloseTo(expected.elements[index], 4);
}

describe('static geometry instancing', () => {
  it('collapses matching meshes into one batch and preserves their world transforms', () => {
    const material = new THREE.MeshStandardMaterial({ color: '#c9927f' });
    const root = new THREE.Group();
    const rotatedGroup = new THREE.Group();
    rotatedGroup.position.set(4, 0.5, -7);
    rotatedGroup.rotation.y = Math.PI / 2;
    root.add(rotatedGroup);
    const placements = [
      { position: [0, 1, 0], scale: [2, 3, 4] },
      { position: [1.5, 2, -3], rotation: [0.1, 0.4, 0], scale: [1, 5, 2] },
      { position: [-3, 0.2, 6], rotation: [0.3, 0, 0.2], scale: [4, 1, 1.5] },
    ];
    const originals = placements.map((placement) => {
      const mesh = primitiveMesh(material, placement);
      rotatedGroup.add(mesh);
      return mesh;
    });
    root.updateMatrixWorld(true);
    const expected = originals.map((mesh) => mesh.matrixWorld.clone());

    const result = instanceStatic(root);
    expect(result).toMatchObject({ batches: 1, instances: 3, collapsedMeshes: 3 });
    expect(rotatedGroup.children).toHaveLength(0);
    const batch = root.children.find((child) => child.isInstancedMesh === true);
    expect(batch).toBeTruthy();
    expect(batch.parent).toBe(root);
    expect(batch.count).toBe(3);
    expect(batch.geometry).toBe(UNIT_GEOMETRY.box());
    expect(batch.material).toBe(material);
    expect(batch.castShadow).toBe(true);
    expect(batch.receiveShadow).toBe(true);
    expect(batch.boundingSphere).toBeTruthy();
    const actual = new THREE.Matrix4();
    expected.forEach((matrix, index) => {
      batch.getMatrixAt(index, actual);
      expectMatrixClose(actual, matrix);
    });
    expect(renderableStats(root)).toMatchObject({ meshes: 0, instancedMeshes: 1, instances: 3 });
  });

  it('keeps excluded, flagged, unique and dynamic geometry untouched', () => {
    const material = new THREE.MeshStandardMaterial({ color: '#eeeeee' });
    const root = new THREE.Group();
    for (let i = 0; i < 2; i += 1) root.add(primitiveMesh(material, { position: [i, 0, 0] }));
    const movable = new THREE.Group();
    for (let i = 0; i < 2; i += 1) movable.add(primitiveMesh(material, { position: [i, 2, 0] }));
    root.add(movable);
    const flagged = new THREE.Group();
    flagged.userData.excludeInstancing = true;
    for (let i = 0; i < 2; i += 1) flagged.add(primitiveMesh(material, { position: [i, 4, 0] }));
    root.add(flagged);
    const uniqueGeometry = new THREE.ConeGeometry(0.2, 1, 6);
    for (let i = 0; i < 2; i += 1) root.add(new THREE.Mesh(uniqueGeometry, material));
    const existing = new THREE.InstancedMesh(UNIT_GEOMETRY.box(), material, 2);
    root.add(existing);

    const result = instanceStatic(root, { excludeSubtrees: [movable] });
    expect(result).toMatchObject({ batches: 1, instances: 2, collapsedMeshes: 2 });
    expect(movable.children).toHaveLength(2);
    expect(flagged.children).toHaveLength(2);
    expect(root.children.filter((child) => child.geometry === uniqueGeometry)).toHaveLength(2);
    expect(existing.parent).toBe(root);
    expect(renderableStats(root)).toMatchObject({ meshes: 6, instancedMeshes: 2, instances: 4 });
  });

  it('keeps a dynamic anchor batch in that anchor’s local space', () => {
    const material = new THREE.MeshStandardMaterial({ color: '#e6d8b8' });
    const root = new THREE.Group();
    const movable = new THREE.Group();
    movable.position.set(5, -0.25, 104);
    movable.rotation.y = 0.4;
    root.add(movable);
    movable.add(primitiveMesh(material, { position: [1, 0.5, -2], scale: [2, 0.5, 3] }));
    movable.add(primitiveMesh(material, { position: [-1, 1, 0], rotation: [0, 0.2, 0], scale: [1, 2, 1] }));
    root.updateMatrixWorld(true);
    const expected = movable.children.map((mesh) => mesh.matrix.clone());

    expect(instanceStatic(root, { excludeSubtrees: [movable] })).toMatchObject({ batches: 0, instances: 0 });
    const result = instanceStatic(movable);
    expect(result).toMatchObject({ batches: 1, instances: 2 });
    const batch = movable.children.find((child) => child.isInstancedMesh === true);
    expect(batch.parent).toBe(movable);
    expect(batch.position.toArray()).toEqual([0, 0, 0]);
    const actual = new THREE.Matrix4();
    expected.forEach((matrix, index) => {
      batch.getMatrixAt(index, actual);
      expectMatrixClose(actual, matrix);
    });

    movable.position.set(-34, 12, 16);
    movable.updateMatrixWorld(true);
    batch.getMatrixAt(0, actual);
    expectMatrixClose(actual, expected[0]);
  });

  it('caches scaled unit primitives without merging different silhouettes', () => {
    const before = cachedPrimitiveCount();
    expect(UNIT_GEOMETRY.box()).toBe(UNIT_GEOMETRY.box());
    const smallPost = UNIT_GEOMETRY.cylinder(0.06, 0.11, 7);
    const largerPost = UNIT_GEOMETRY.cylinder(0.12, 0.22, 7);
    const differentTaper = UNIT_GEOMETRY.cylinder(0.07, 0.11, 7);
    const differentSegments = UNIT_GEOMETRY.cylinder(0.06, 0.11, 8);
    expect(smallPost).toBe(largerPost);
    expect(smallPost).not.toBe(differentTaper);
    expect(smallPost).not.toBe(differentSegments);
    expect(UNIT_GEOMETRY.sphere(0)).not.toBe(UNIT_GEOMETRY.sphere(1));
    expect(UNIT_GEOMETRY.sphere(1)).toBe(UNIT_GEOMETRY.sphere(1));
    expect(cachedPrimitiveCount()).toBeGreaterThanOrEqual(before);
  });
});
