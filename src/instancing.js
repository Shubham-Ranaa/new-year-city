import * as THREE from 'three';

const geometryCache = new Map();
const cache = (key, create) => {
  if (!geometryCache.has(key)) {
    const geometry = create();
    geometry.userData.instancingPrimitive = true;
    geometryCache.set(key, geometry);
  }
  return geometryCache.get(key);
};

/**
 * Shared unit primitives. Every repeated mesh scales one of these instead of
 * allocating and uploading a new geometry, and the collector below groups them
 * into one static InstancedMesh per geometry + material pair.
 */
export const UNIT_GEOMETRY = Object.freeze({
  box() {
    return cache('box', () => new THREE.BoxGeometry(1, 1, 1));
  },
  cylinder(top, bottom, segments = 16) {
    const base = Math.abs(bottom) > 1e-6 ? bottom : 1;
    const ratio = Math.abs(bottom) > 1e-6 ? top / base : 0;
    return cache(`cylinder:${ratio}:${segments}`, () => new THREE.CylinderGeometry(ratio, 1, 1, segments));
  },
  sphere(detail = 1) {
    return cache(`sphere:${detail}`, () => new THREE.IcosahedronGeometry(1, detail));
  },
});

const isPrimitiveMesh = (object) => (
  object.isMesh
  && !object.isInstancedMesh
  && !object.isSkinnedMesh
  && object.geometry?.userData?.instancingPrimitive === true
  && object.material
  && !Array.isArray(object.material)
);

/**
 * Collapse repeated primitive meshes under an anchor into InstancedMeshes.
 *
 * - Matrices are baked relative to `anchor`, so batches remain attached to
 *   movable groups such as the boat or balloon.
 * - Subtrees in `excludeSubtrees`, and anything under an object flagged
 *   `userData.excludeInstancing`, keep their original Mesh nodes (animated
 *   clock hands, flame, etc.).
 * - Groups containing only a single mesh are left untouched: a one-instance
 *   InstancedMesh would add indirection without reducing draw calls.
 */
export function instanceStatic(anchor, { excludeSubtrees = [], minCount = 2 } = {}) {
  anchor.updateMatrixWorld(true);
  const inverseAnchor = new THREE.Matrix4().copy(anchor.matrixWorld).invert();
  const excluded = new Set(excludeSubtrees);
  const buckets = new Map();
  const visit = (object, blocked = false) => {
    if (object !== anchor && excluded.has(object)) return;
    const skip = blocked || object.userData?.excludeInstancing === true;
    if (!skip && isPrimitiveMesh(object) && object.visible !== false) {
      const material = object.material;
      const key = `${object.geometry.uuid}|${material.uuid}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { geometry: object.geometry, material, sources: [], matrices: [] };
        buckets.set(key, bucket);
      }
      bucket.sources.push(object);
      bucket.matrices.push(new THREE.Matrix4().multiplyMatrices(inverseAnchor, object.matrixWorld));
    }
    for (const child of object.children) visit(child, skip);
  };
  visit(anchor);

  const result = { batches: 0, instances: 0, collapsedMeshes: 0, skippedSingleMeshes: 0 };
  const pendingRemovals = [];
  for (const bucket of buckets.values()) {
    const count = bucket.sources.length;
    if (count < minCount) {
      result.skippedSingleMeshes += count;
      continue;
    }
    const batch = new THREE.InstancedMesh(bucket.geometry, bucket.material, count);
    batch.name = `instances:${bucket.geometry.userData.instancingPrimitive ? bucket.geometry.type : 'primitive'}`;
    batch.userData.instancedBatch = true;
    batch.castShadow = bucket.sources.every((source) => source.castShadow);
    batch.receiveShadow = bucket.sources.some((source) => source.receiveShadow);
    bucket.matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
    batch.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingBox();
    batch.computeBoundingSphere();
    anchor.add(batch);
    pendingRemovals.push(...bucket.sources);
    result.batches += 1;
    result.instances += count;
    result.collapsedMeshes += count;
  }
  for (const source of pendingRemovals) source.removeFromParent();
  return result;
}

/** Count renderable nodes and instances for diagnostics and regression tests. */
export function renderableStats(root) {
  const stats = { meshes: 0, instancedMeshes: 0, instances: 0, points: 0, lines: 0 };
  root.traverse((object) => {
    if (object.isInstancedMesh) {
      stats.instancedMeshes += 1;
      stats.instances += object.count;
    } else if (object.isMesh && !object.isSkinnedMesh) {
      stats.meshes += 1;
    }
    if (object.isPoints) stats.points += 1;
    if (object.isLine) stats.lines += 1;
  });
  return stats;
}

/** Test-only: count shared unit geometries currently cached. */
export function cachedPrimitiveCount() {
  return geometryCache.size;
}
