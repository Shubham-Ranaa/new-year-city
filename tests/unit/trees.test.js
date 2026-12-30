import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  TREE_DEFAULTS,
  LEAF_TEXTURE_SIZE,
  makeTreeRng,
  generateTree,
  buildBranchGeometry,
  leafClusterShapes,
  leafAlphaAt,
  leafCoverage,
  createLeafTexture,
  createFractalForest,
} from '../../src/trees.js';

describe('fractal tree generation', () => {
  it('grows deterministic branching trees with decaying limb lengths and radii', () => {
    const a = generateTree(101);
    const b = generateTree(101);
    expect(a).toEqual(b);
    expect(a.segments.length).toBeGreaterThanOrEqual(18);
    expect(a.segments.length).toBeLessThanOrEqual(40);
    expect(a.leaves.length).toBeGreaterThan(20);
    expect(a.height).toBeGreaterThan(3.5);
    expect(a.height).toBeLessThan(9);
    // Crown stays narrower than the tree is tall (reads as a tree, not a bush).
    expect(a.radius).toBeLessThan(a.height);

    const trunk = a.segments[0];
    expect(trunk.y0).toBeCloseTo(0, 6);
    expect(trunk.z0).toBeCloseTo(0, 6);
    expect(trunk.r0).toBe(TREE_DEFAULTS.trunkRadius);
    expect(trunk.r1).toBeLessThan(trunk.r0);
    // Every non-root segment starts where an earlier segment ended (connected tree).
    const endKeys = new Set(a.segments.map((s) => `${s.x1.toFixed(4)},${s.y1.toFixed(4)},${s.z1.toFixed(4)}`));
    for (const seg of a.segments.slice(1)) {
      const startKey = `${seg.x0.toFixed(4)},${seg.y0.toFixed(4)},${seg.z0.toFixed(4)}`;
      expect(endKeys.has(startKey)).toBe(true);
    }
    const minR = Math.min(...a.segments.map((s) => s.r1));
    expect(minR).toBeGreaterThan(0.01);
  });

  it('makes distinct variants with different seeds and supports depth', () => {
    const a = generateTree(7);
    const b = generateTree(8);
    expect(a.segments).not.toEqual(b.segments);
    const shallow = generateTree(7, { depth: 2 });
    expect(shallow.segments.length).toBeLessThan(a.segments.length);
    const deep = generateTree(7, { depth: 4 });
    expect(deep.segments.length).toBeGreaterThan(a.segments.length);
    // Leaves sit above the ground around branch tips.
    for (const leaf of a.leaves) {
      expect(Number.isFinite(leaf.x + leaf.y + leaf.z + leaf.size + leaf.rot)).toBe(true);
      expect(leaf.y).toBeGreaterThan(1.4);
      expect(leaf.size).toBeGreaterThan(0.3);
    }
  });

  it('builds finite merged branch geometry for instancing', () => {
    const geo = buildBranchGeometry(generateTree(21), 5);
    const pos = geo.getAttribute('position');
    expect(pos.count).toBeGreaterThan(200);
    expect(geo.getAttribute('normal')).toBeTruthy();
    for (let i = 0; i < pos.count; i += 7) {
      expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    }
    const bounds = new THREE.Box3().setFromBufferAttribute(pos);
    expect(bounds.max.y).toBeGreaterThan(3);
    // Tapered joints at limb forks may dip a few centimetres below the ground plane.
    expect(bounds.min.y).toBeGreaterThan(-0.2);
  });
});

describe('alpha-masked leaf clusters', () => {
  it('draws a deterministic cluster with transparent corners (cut-out mask)', () => {
    const a = leafClusterShapes(13);
    const b = leafClusterShapes(13);
    expect(a).toEqual(b);
    expect(a.size).toBe(LEAF_TEXTURE_SIZE);
    expect(a.shapes.length).toBeGreaterThanOrEqual(24);
    for (const s of a.shapes) {
      expect(s.x - s.rx).toBeGreaterThan(0);
      expect(s.x + s.rx).toBeLessThan(a.size);
      expect(s.y - s.ry * 2.1).toBeGreaterThan(-a.size * 0.3);
      expect(s.y + s.ry * 2.1).toBeLessThan(a.size * 1.3);
      expect(s.rx).toBeGreaterThan(8);
      expect(s.color).toHaveLength(3);
    }
    // Corners are empty → alpha masking cuts the leaf shape out of the quad.
    expect(leafAlphaAt(a, 2, 2)).toBe(0);
    expect(leafAlphaAt(a, a.size - 2, 2)).toBe(0);
    expect(leafAlphaAt(a, 2, a.size - 2)).toBe(0);
    const coverage = leafCoverage(a);
    expect(coverage).toBeGreaterThan(0.25);
    expect(coverage).toBeLessThan(0.8);
    // A different seed produces a different mask.
    expect(leafClusterShapes(14).shapes).not.toEqual(a.shapes);
  });

  it('returns null texture in Node (no document) and deterministic rng', () => {
    expect(createLeafTexture()).toBeNull();
    const r1 = makeTreeRng(5), r2 = makeTreeRng(5);
    expect(r1()).toBe(r2());
    expect(r1()).not.toBe(makeTreeRng(5)());
  });
});

describe('fractal forest instancing', () => {
  it('creates one branch + leaf InstancedMesh per used variant with shadows', () => {
    const root = new THREE.Group();
    const placements = Array.from({ length: 10 }, (_, i) => ({ x: i * 3, z: -i * 2, s: 1 }));
    const forest = createFractalForest(root, placements, { variants: 4, seed: 77 });
    expect(forest.totals.variants).toBe(4);
    expect(forest.totals.trees).toBe(10);
    expect(forest.totals.leaves).toBeGreaterThan(200);
    expect(forest.totals.branches).toBeGreaterThan(60);
    expect(forest.leafTexture).toBeNull();
    const group = root.getObjectByName('fractal-trees');
    expect(group).toBeTruthy();
    const branchMeshes = group.children.filter((c) => c.name.startsWith('tree-branches'));
    const leafMeshes = group.children.filter((c) => c.name.startsWith('tree-leaves'));
    expect(branchMeshes).toHaveLength(4);
    expect(leafMeshes).toHaveLength(4);
    for (const mesh of branchMeshes) {
      expect(mesh.isInstancedMesh).toBe(true);
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.material.map).toBeNull();
    }
    for (const mesh of leafMeshes) {
      expect(mesh.isInstancedMesh).toBe(true);
      expect(mesh.castShadow).toBe(true);
      expect(mesh.material.alphaTest).toBeGreaterThan(0.3);
      expect(mesh.material.side).toBe(THREE.DoubleSide);
      // Alpha-tested depth material so shadows match the cut-out leaf shape.
      expect(mesh.material.customDepthMaterial).toBeTruthy();
      expect(mesh.material.customDepthMaterial.alphaTest).toBe(mesh.material.alphaTest);
      expect(mesh.count).toBeGreaterThan(0);
    }
    // Total instances match the reported tree count.
    expect(branchMeshes.reduce((n, m) => n + m.count, 0)).toBe(10);
    expect(leafMeshes.reduce((n, m) => n + m.count, 0)).toBe(forest.totals.leaves);
  });
});
