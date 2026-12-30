import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyProceduralPattern } from './proceduralTextures.js';

/**
 * Fractal island trees + alpha-masked leaf cards.
 *
 * Each tree variant is grown with a deterministic recursive branching rule
 * (trunk → 3 limbs → 2 children each …), converted into a single tapered
 * branch geometry, and stamped around the island as an InstancedMesh. Leaves
 * are instanced quads textured with a procedurally drawn leaf-cluster canvas
 * used as an alpha mask (alphaTest cutout, plus a matching depth material so
 * the cut-out shape casts the shadow instead of a solid square).
 */

export const TREE_DEFAULTS = Object.freeze({
  depth: 3,
  trunkLength: 3.1,
  trunkRadius: 0.34,
  lengthDecay: 0.7,
  radiusDecay: 0.6,
  spread: 0.52,
  radialSegments: 5,
  leavesPerTip: 4,
  leafSize: 1.55,
});

export const LEAF_TEXTURE_SIZE = 256;

export function makeTreeRng(seed = 20260101) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const normalize = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rotate unit vector `dir` by `angle` around a perpendicular axis at azimuth `phi`. */
function branchDirection(dir, angle, phi) {
  // Build a stable basis perpendicular to dir.
  const ref = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize(cross(dir, ref));
  const v = normalize(cross(dir, u));
  const lateral = normalize(add(scale(u, Math.cos(phi)), scale(v, Math.sin(phi))));
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  return normalize(add(scale(dir, cosA), scale(lateral, sinA)));
}

/**
 * Grow one deterministic fractal tree.
 * @returns {{segments: Array, leaves: Array, height: number, radius: number}}
 */
export function generateTree(seed = 1, options = {}) {
  const cfg = { ...TREE_DEFAULTS, ...options };
  const rng = makeTreeRng(seed);
  const segments = [];
  const leaves = [];
  let height = 0;
  let radius = 0;
  const golden = 2.399963229728653;

  const grow = (start, dir, length, thickness, depthIndex, azimuthBase) => {
    const end = add(start, scale(dir, length));
    const r1 = thickness * cfg.radiusDecay;
    segments.push({ x0: start[0], y0: start[1], z0: start[2], x1: end[0], y1: end[1], z1: end[2], r0: thickness, r1 });
    height = Math.max(height, end[1] + 0.4);
    radius = Math.max(radius, Math.hypot(end[0], end[2]) + 0.6);
    if (depthIndex >= cfg.depth) {
      // Terminal twig: cluster leaf anchors around the tip.
      for (let i = 0; i < cfg.leavesPerTip; i += 1) {
        const a = rng() * Math.PI * 2;
        const r = 0.15 + rng() * 0.45;
        leaves.push({
          x: end[0] + Math.cos(a) * r,
          y: end[1] + (rng() - 0.35) * 0.45,
          z: end[2] + Math.sin(a) * r,
          size: cfg.leafSize * (0.72 + rng() * 0.5),
          rot: rng() * Math.PI * 2,
          tilt: (rng() - 0.5) * 0.9,
          shade: 0.78 + rng() * 0.34,
        });
      }
      return;
    }
    // One or two leaf anchors along deeper limbs give the canopy volume.
    if (depthIndex >= cfg.depth - 1) {
      leaves.push({
        x: end[0] + (rng() - 0.5) * 0.6,
        y: end[1] + 0.15,
        z: end[2] + (rng() - 0.5) * 0.6,
        size: cfg.leafSize * (0.68 + rng() * 0.36),
        rot: rng() * Math.PI * 2,
        tilt: (rng() - 0.5) * 0.8,
        shade: 0.72 + rng() * 0.3,
      });
      if (rng() > 0.45) {
        leaves.push({
          x: end[0] + (rng() - 0.5) * 0.9,
          y: end[1] - 0.25 + rng() * 0.3,
          z: end[2] + (rng() - 0.5) * 0.9,
          size: cfg.leafSize * (0.55 + rng() * 0.3),
          rot: (rng() * Math.PI * 2),
          tilt: (rng() - 0.5) * 0.8,
          shade: 0.7 + rng() * 0.28,
        });
      }
    }
    const children = depthIndex === 0 ? 3 : 2;
    for (let i = 0; i < children; i += 1) {
      const azimuth = azimuthBase + depthIndex * 0.7 + i * golden + (rng() - 0.5) * 0.35;
      const spread = cfg.spread * (0.72 + rng() * 0.5) * (depthIndex === 0 ? 1.15 : 1);
      const childDir = branchDirection(dir, spread, azimuth);
      // Lift branches slightly toward the sky so the crown reads as a tree.
      childDir[1] += depthIndex === 0 ? 0.2 : 0.1;
      const normalized = normalize(childDir);
      grow(end, normalized, length * cfg.lengthDecay * (0.86 + rng() * 0.22), r1, depthIndex + 1, azimuth);
    }
  };

  // Slightly leaning trunk from the ground.
  const lean = (rng() - 0.5) * 0.16;
  const trunkDir = normalize([lean, 1, (rng() - 0.5) * 0.14]);
  grow([0, 0, 0], trunkDir, cfg.trunkLength * (0.9 + rng() * 0.22), cfg.trunkRadius, 0, rng() * Math.PI * 2);
  return { segments, leaves, height, radius };
}

/** Build merged tapered-cylinder branch geometry for one tree prototype. */
export function buildBranchGeometry(tree, radialSegments = TREE_DEFAULTS.radialSegments) {
  const up = new THREE.Vector3(0, 1, 0);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const pieces = [];
  for (const seg of tree.segments) {
    from.set(seg.x0, seg.y0, seg.z0);
    to.set(seg.x1, seg.y1, seg.z1);
    dir.subVectors(to, from);
    const length = dir.length();
    if (length < 1e-4) continue;
    dir.divideScalar(length);
    // CylinderGeometry is Y-up, base radius first argument order (top, bottom).
    const piece = new THREE.CylinderGeometry(Math.max(0.012, seg.r1), Math.max(0.016, seg.r0), length, radialSegments, 1, true);
    quat.setFromUnitVectors(up, dir);
    mid.addVectors(from, to).multiplyScalar(0.5);
    piece.applyQuaternion(quat);
    piece.translate(mid.x, mid.y, mid.z);
    pieces.push(piece);
  }
  if (!pieces.length) {
    return new THREE.BufferGeometry();
  }
  const merged = mergeGeometries(pieces, false);
  for (const piece of pieces) piece.dispose();
  merged.computeVertexNormals();
  return merged;
}

/** Deterministic leaf shapes for the alpha-mask texture (pure; also used by tests). */
export function leafClusterShapes(seed = 13, size = LEAF_TEXTURE_SIZE) {
  const rng = makeTreeRng(seed);
  const shapes = [];
  const count = 34;
  const palette = [[92, 148, 78], [116, 170, 86], [74, 128, 70], [136, 186, 98], [62, 112, 66]];
  for (let i = 0; i < count; i += 1) {
    // Cluster around a few lobes so the cut-out outline stays irregular.
    const lobe = i % 5;
    const la = (lobe / 5) * Math.PI * 2 + 0.4;
    const lr = lobe === 4 ? 0.08 : 0.26 + rng() * 0.05;
    const cx = size * (0.5 + Math.cos(la) * lr + (rng() - 0.5) * 0.16);
    const cy = size * (0.5 + Math.sin(la) * lr + (rng() - 0.5) * 0.16);
    const rx = size * (0.085 + rng() * 0.05);
    const ry = rx * (0.45 + rng() * 0.18);
    const rot = rng() * Math.PI;
    shapes.push({
      x: cx, y: cy, rx, ry, rot,
      color: palette[i % palette.length].map((c) => Math.min(255, c + Math.floor((rng() - 0.5) * 26))),
    });
  }
  return { size, shapes };
}

/** Point-in-ellipse alpha test for the leaf cluster (1 inside a leaf, 0 outside). */
export function leafAlphaAt(cluster, px, py) {
  const { shapes } = cluster;
  for (let i = 0; i < shapes.length; i += 1) {
    const s = shapes[i];
    const dx = px - s.x, dy = py - s.y;
    const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    const ux = dx * c - dy * sn;
    const uy = dx * sn + dy * c;
    if ((ux * ux) / (s.rx * s.rx) + (uy * uy) / (s.ry * s.ry) <= 1) return 1;
  }
  return 0;
}

/** Fraction of sample points covered by leaves; corners must remain empty (alpha cutout). */
export function leafCoverage(cluster, steps = 32) {
  const { size } = cluster;
  let covered = 0, total = 0;
  for (let y = 0; y < steps; y += 1) {
    for (let x = 0; x < steps; x += 1) {
      const px = ((x + 0.5) / steps) * size;
      const py = ((y + 0.5) / steps) * size;
      if (leafAlphaAt(cluster, px, py)) covered += 1;
      total += 1;
    }
  }
  return covered / total;
}

/** Draw the deterministic leaf-cluster alpha mask into a canvas and wrap as a texture. */
export function createLeafTexture(seed = 13) {
  if (typeof document === 'undefined') return null;
  const size = LEAF_TEXTURE_SIZE;
  const cluster = leafClusterShapes(seed, size);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  for (const s of cluster.shapes) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.rot);
    ctx.fillStyle = `rgb(${s.color[0]},${s.color[1]},${s.color[2]})`;
    ctx.beginPath();
    // Pointed leaf: two quadratic curves meeting at the tip.
    ctx.moveTo(-s.rx, 0);
    ctx.quadraticCurveTo(0, -s.ry * 2.1, s.rx, 0);
    ctx.quadraticCurveTo(0, s.ry * 2.1, -s.rx, 0);
    ctx.fill();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'island-leaf-cluster-alpha';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function createBarkMaterial(hex = '#644d35') {
  const bark = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.92, metalness: 0 });
  applyProceduralPattern(bark, 'wood');
  return bark;
}

function createLeafMaterial(texture) {
  const leaf = new THREE.MeshStandardMaterial({
    map: texture ?? null,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0,
    color: '#ffffff',
  });
  leaf.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture ?? null,
    alphaTest: 0.42,
  });
  return leaf;
}

/**
 * Create the fractal forest as four variant InstancedMeshes (branches + leaf
 * cards). Placements keep the previous island tree coordinates so gameplay,
 * petals and colliders stay unchanged.
 */
export function createFractalForest(root, placements, { variants = 4, seed = 77, depth = TREE_DEFAULTS.depth } = {}) {
  const rng = makeTreeRng(seed);
  const leafTexture = createLeafTexture(seed + 5);
  const bark = createBarkMaterial();
  const leafMaterial = createLeafMaterial(leafTexture);
  const branchMaterial = bark;
  const group = new THREE.Group();
  group.name = 'fractal-trees';

  const buckets = Array.from({ length: variants }, () => []);
  placements.forEach((placement, index) => { buckets[index % variants].push(placement); });

  const leafGeometry = new THREE.PlaneGeometry(1, 1, 1, 1);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const rot = new THREE.Matrix4();
  const totals = { variants: 0, trees: 0, branches: 0, leaves: 0 };

  buckets.forEach((list, variantIndex) => {
    if (!list.length) return;
    const prototype = generateTree(seed + variantIndex * 131 + 7, { depth });
    const branchGeometry = buildBranchGeometry(prototype);
    const branches = new THREE.InstancedMesh(branchGeometry, branchMaterial, list.length);
    branches.name = `tree-branches-${variantIndex}`;

    const leafTotal = list.length * prototype.leaves.length;
    const leaves = new THREE.InstancedMesh(leafGeometry, leafMaterial, leafTotal);
    leaves.name = `tree-leaves-${variantIndex}`;

    let leafIndex = 0;
    list.forEach((placement, instanceIndex) => {
      const s = placement.s ?? 1;
      const yaw = placement.rot ?? (rng() * Math.PI * 2);
      dummy.position.set(placement.x, 0, placement.z);
      // A gentle per-tree pitch/roll uses the prototype's natural lean instead.
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(s * (0.92 + rng() * 0.16), s, s * (0.92 + rng() * 0.16));
      dummy.updateMatrix();
      branches.setMatrixAt(instanceIndex, dummy.matrix);
      dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      rot.copy(dummy.matrix);

      for (const leaf of prototype.leaves) {
        // World position = placement transform × prototype leaf anchor.
        dummy.position.set(placement.x + leaf.x * s, leaf.y * s, placement.z + leaf.z * s);
        dummy.rotation.set(leaf.tilt, yaw + leaf.rot, 0.15 * Math.sin(leaf.rot));
        dummy.scale.set(s * leaf.size, s * leaf.size, s * leaf.size);
        dummy.updateMatrix();
        leaves.setMatrixAt(leafIndex, dummy.matrix);
        const shade = leaf.shade * (0.9 + rng() * 0.2);
        color.setRGB(Math.min(1.15, 0.86 * shade), Math.min(1.15, 1.0 * shade), Math.min(1.15, 0.78 * shade));
        leaves.setColorAt(leafIndex, color);
        leafIndex += 1;
      }
    });

    branches.castShadow = true; branches.receiveShadow = true;
    leaves.castShadow = true; leaves.receiveShadow = false;
    branches.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    branches.computeBoundingSphere?.();
    leaves.computeBoundingSphere?.();
    group.add(branches, leaves);
    totals.variants += 1;
    totals.trees += list.length;
    totals.branches += prototype.segments.length;
    totals.leaves += leafTotal;
  });

  root.add(group);
  // `leafGeometry` is shared by all leaf InstancedMeshes; branch geometries are per variant.
  group.userData.treeStats = { ...totals, leafTexture: Boolean(leafTexture) };
  return { group, totals: { ...totals, leafTexture: Boolean(leafTexture) }, leafTexture, bark, leafMaterial };
}
