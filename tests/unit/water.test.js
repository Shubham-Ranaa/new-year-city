import { describe, it, expect } from 'vitest';
import {
  WATER_LEVEL,
  WATER_WAVES,
  WATER_PROFILES,
  waterProfile,
  sampleGerstner,
  waveMaxAmplitude,
  totalWaveSteepness,
  reflectionSize,
  sampleFlowMap,
  buildOceanGeometry,
  WATER_MODES,
} from '../../src/water.js';
import { requestedWaterMode } from '../../src/scene.js';

describe('Gerstner ocean waves', () => {
  it('defines both low and high profiles with stronger waves on high', () => {
    expect(Object.keys(WATER_PROFILES).sort()).toEqual(['high', 'low']);
    expect(waterProfile('low').waves).toBe(3);
    expect(waterProfile('high').waves).toBe(4);
    expect(waterProfile('unknown')).toEqual(waterProfile('low'));
    expect(waterMaxAmplitudeSafe('high')).toBeGreaterThan(waveMaxAmplitude('low'));
    // Waves stay tall enough to read but crests stay below the beach top (-0.11).
    expect(WATER_LEVEL + waveMaxAmplitude(waterProfile('low').waves)).toBeLessThan(-0.11);
    expect(WATER_LEVEL + waveMaxAmplitude(waterProfile('high').waves)).toBeLessThan(-0.11);
    expect(waveMaxAmplitude(waterProfile('high').waves)).toBeLessThan(0.5);
  });

  it('keeps steepness below the looping threshold for every wave train', () => {
    // Each wave's orbital steepness is k * amplitude; sum < 1 avoids self-intersecting crests.
    expect(totalWaveSteepness(WATER_WAVES.length)).toBeLessThan(0.35);
    for (const wave of WATER_WAVES) {
      const [dirX, dirZ, amplitude, wavelength] = wave;
      expect(Math.hypot(dirX, dirZ)).toBeCloseTo(1, 5);
      expect(amplitude).toBeGreaterThan(0.02);
      expect(wavelength).toBeGreaterThan(10);
    }
  });

  it('displaces the surface vertically and horizontally with analytic normals', () => {
    const a = sampleGerstner(10, 20, 0.5);
    const b = sampleGerstner(10, 20, 1.1);
    expect(a.y).not.toBeCloseTo(b.y);
    expect(Math.abs(a.y)).toBeLessThanOrEqual(waveMaxAmplitude(WATER_WAVES.length) + 1e-9);
    // Trochoidal displacement pulls vertices horizontally too.
    expect(Math.abs(a.x - 10)).toBeGreaterThan(0.001);
    expect(Math.abs(a.z - 20)).toBeGreaterThan(0.001);
    // Normals are unit length and tilt away from vertical on a moving ocean.
    for (const sample of [a, b]) {
      expect(Math.hypot(...sample.normal)).toBeCloseTo(1, 5);
      expect(sample.normal[1]).toBeGreaterThan(0.8);
      expect(Math.abs(sample.normal[0]) + Math.abs(sample.normal[2])).toBeGreaterThan(0.001);
    }
  });

  it('only includes the requested number of wave trains', () => {
    const low = sampleGerstner(5, 5, 2, 3);
    const full = sampleGerstner(5, 5, 2, 4);
    expect(Number.isFinite(low.y)).toBe(true);
    expect(Math.abs(full.y - low.y)).toBeGreaterThan(0.0001);
  });
});

function waterMaxAmplitudeSafe(quality) {
  return waveMaxAmplitude(waterProfile(quality).waves);
}

describe('polar ocean grid', () => {
  it('builds a dense-near, coarse-far disc with finite positions and valid indices', () => {
    const geo = buildOceanGeometry({ angularSegments: 24, radialRings: 16, radius: 100, power: 2.2 });
    const pos = geo.getAttribute('position');
    expect(pos.count).toBe(25 * 17);
    expect(geo.getIndex().count).toBe((25 - 1) * (17 - 1) * 6);
    for (let i = 0; i < pos.count; i += 1) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Math.hypot(pos.getX(i), pos.getY(i))).toBeLessThanOrEqual(100.0001);
    }
    // Inner ring spacing is far tighter than outer ring spacing.
    const radiusAt = (ring) => Math.hypot(pos.getX(ring * 25), pos.getY(ring * 25));
    const innerGap = radiusAt(1) - radiusAt(0);
    const outerGap = radiusAt(16) - radiusAt(15);
    expect(innerGap).toBeGreaterThan(0);
    expect(outerGap).toBeGreaterThan(innerGap * 8);
    const index = geo.getIndex();
    for (let i = 0; i < index.count; i += 1) {
      const v = index.getX(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(pos.count);
    }
  });

  it('keeps low/high profile angular x radial grids affordable and distinct', () => {
    const low = WATER_PROFILES.low;
    const high = WATER_PROFILES.high;
    expect(low.angularSegments).toBeLessThan(high.angularSegments);
    expect(low.radialRings).toBeLessThan(high.radialRings);
    const lowTris = low.angularSegments * low.radialRings * 2;
    const highTris = high.angularSegments * high.radialRings * 2;
    expect(lowTris).toBeLessThan(16000);
    expect(highTris).toBeLessThan(30000);
    // Near-shore radial spacing stays fine enough for the shortest Gerstner wavelength.
    const radiusAt = (t) => 1600 * Math.pow(t, 2.2);
    const shoreGap = radiusAt(13 / low.radialRings) - radiusAt(12 / low.radialRings);
    expect(shoreGap).toBeLessThan(9);
    const midGap = radiusAt(21 / low.radialRings) - radiusAt(20 / low.radialRings);
    const shortest = WATER_WAVES[low.waves - 1][3];
    expect(shortest / midGap).toBeGreaterThan(5);
  });
});

describe('planar reflection and flow map', () => {
  it('chooses half-res reflection on low and 0.75x on high with a width cap', () => {
    const low = waterProfile('low');
    const high = waterProfile('high');
    expect(reflectionSize(low, 1024, 640, 1)).toEqual([512, 320]);
    expect(reflectionSize(high, 1024, 640, 1)).toEqual([768, 480]);
    expect(reflectionSize(low, 390, 844, 1)[0]).toBe(195);
    const capped = reflectionSize(low, 1600, 900, 1.5);
    expect(capped[0]).toBeLessThanOrEqual(low.reflectionMaxWidth);
    expect(capped[0]).toBeGreaterThanOrEqual(1);
    expect(reflectionSize(low, 0, 0, 1)).toEqual([1, 1]);
  });

  it('samples a deterministic, unit-length, tileable flow field with foam seeds', () => {
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const [r, g, b] = sampleFlowMap(x / 8 + 0.01, y / 8 + 0.02);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(1);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
      }
    }
    // Same UV → identical; wrapped UV → matches.
    const a = sampleFlowMap(0.37, 0.61);
    expect(sampleFlowMap(0.37, 0.61)).toEqual(a);
    const wrapped = sampleFlowMap(1.37, -0.39);
    for (let i = 0; i < 3; i += 1) expect(wrapped[i]).toBeCloseTo(a[i], 10);
    // Direction is never zero (encoded around 0.5).
    const [r, g] = sampleFlowMap(0.5, 0.5);
    expect(Math.hypot(r * 2 - 1, g * 2 - 1)).toBeGreaterThan(0.5);
  });

  it('parses the legacy water query flag and lists water modes', () => {
    expect(WATER_MODES).toEqual(['gerstner-planar-flow', 'legacy']);
    expect(requestedWaterMode('?water=legacy')).toBe('legacy');
    expect(requestedWaterMode('?foo=1&water=legacy')).toBe('legacy');
    expect(requestedWaterMode('?water=auto')).toBe('auto');
    expect(requestedWaterMode('')).toBe('auto');
    expect(requestedWaterMode('not a query')).toBe('auto');
  });
});
