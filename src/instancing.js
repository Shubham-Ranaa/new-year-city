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
/**
 * Bevelled (chamfered) unit box: 6 inset faces + 12 edge chamfers + 8 corner
 * triangles = 44 flat-shaded triangles instead of a 12-triangle cube. The
 * chamfers catch light, so cornices, plinths, capitals and trim read as
 * crafted stone/wood instead of raw blocks, while the geometry stays a shared
 * unit primitive that every instance scales.
 */
export function createChamferBoxGeometry(bevel = 0.06) {
  const b = Math.min(0.45, Math.max(0.005, bevel));
  const h = 0.5 - b;
  const corner = (sx, sy, sz, axis) => {
    if (axis === 0) return [sx * 0.5, sy * h, sz * h];
    if (axis === 1) return [sx * h, sy * 0.5, sz * h];
    return [sx * h, sy * h, sz * 0.5];
  };
  const positions = [];
  const pushTriangle = (a, b2, c) => {
    // Auto-orient every triangle outward from the cube centre.
    const ux = b2[0] - a[0], uy = b2[1] - a[1], uz = b2[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = a[0] + b2[0] + c[0], cy = a[1] + b2[1] + c[1], cz = a[2] + b2[2] + c[2];
    if (nx * cx + ny * cy + nz * cz < 0) { const swap = b2; b2 = c; c = swap; }
    positions.push(a[0], a[1], a[2], b2[0], b2[1], b2[2], c[0], c[1], c[2]);
  };
  const pushQuad = (a, b2, c, d) => { pushTriangle(a, b2, c); pushTriangle(a, c, d); };
  for (const sx of [-1, 1]) pushQuad(corner(sx, -1, -1, 0), corner(sx, -1, 1, 0), corner(sx, 1, 1, 0), corner(sx, 1, -1, 0));
  for (const sy of [-1, 1]) pushQuad(corner(-1, sy, -1, 1), corner(-1, sy, 1, 1), corner(1, sy, 1, 1), corner(1, sy, -1, 1));
  for (const sz of [-1, 1]) pushQuad(corner(-1, -1, sz, 2), corner(-1, 1, sz, 2), corner(1, 1, sz, 2), corner(1, -1, sz, 2));
  // Edge chamfers: each edge connects the two faces that meet along it.
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    pushQuad(corner(-1, sy, sz, 1), corner(1, sy, sz, 1), corner(1, sy, sz, 2), corner(-1, sy, sz, 2));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    pushQuad(corner(sx, -1, sz, 0), corner(sx, 1, sz, 0), corner(sx, 1, sz, 2), corner(sx, -1, sz, 2));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    pushQuad(corner(sx, sy, -1, 0), corner(sx, sy, 1, 0), corner(sx, sy, 1, 1), corner(sx, sy, -1, 1));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    pushTriangle(corner(sx, sy, sz, 0), corner(sx, sy, sz, 1), corner(sx, sy, sz, 2));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export const UNIT_GEOMETRY = Object.freeze({
  box() {
    return cache('box', () => new THREE.BoxGeometry(1, 1, 1));
  },
  chamferBox() {
    return cache('chamferBox', () => createChamferBoxGeometry(0.06));
  },
  cylinder(top, bottom, segments = 16) {
    const base = Math.abs(bottom) > 1e-6 ? bottom : 1;
    const ratio = Math.abs(bottom) > 1e-6 ? top / base : 0;
    return cache(`cylinder:${ratio}:${segments}`, () => new THREE.CylinderGeometry(ratio, 1, 1, segments));
  },
  torus(tubeRatio = 0.25, radialSegments = 6, tubularSegments = 20) {
    // Quantise the tube ratio to 0.01 steps so the many slightly different
    // rings around the island (bezels, rails, ladder hoops) share a handful of
    // geometries instead of caching one per call site.
    const ratio = Math.round(Math.max(0.02, Math.min(0.9, tubeRatio)) * 100) / 100;
    const radial = Math.max(3, Math.round(radialSegments));
    const tubular = Math.max(3, Math.round(tubularSegments));
    return cache(`torus:${ratio.toFixed(2)}:${radial}:${tubular}`, () => new THREE.TorusGeometry(1, ratio, radial, tubular));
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
