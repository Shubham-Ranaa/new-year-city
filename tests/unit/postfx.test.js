import { describe, it, expect } from 'vitest';
import {
  BLOOM_PROFILES,
  AO_PROFILES,
  POSTFX_PASS_ORDER,
  HDR_MSAA_SAMPLES,
  bloomProfile,
  aoProfile,
  supportsHDRPostFX,
  summarizeRenderStats,
} from '../../src/postfx.js';
import { SHADOW_PROFILES, shadowProfile } from '../../src/scene.js';

describe('emissive bloom post-processing configuration', () => {
  it('defines an HDR bloom profile for both mobile-first low and desktop high quality', () => {
    expect(Object.keys(BLOOM_PROFILES).sort()).toEqual(['high', 'low']);
    for (const name of ['low', 'high']) {
      const profile = bloomProfile(name);
      expect(profile).toEqual(BLOOM_PROFILES[name]);
      expect(profile.strength).toBeGreaterThan(0);
      expect(profile.strength).toBeLessThanOrEqual(1.2);
      expect(profile.radius).toBeGreaterThan(0);
      expect(profile.radius).toBeLessThanOrEqual(1);
      // Threshold is in linear HDR before ACES: emissive lamps sit well above it,
      // while ordinary mid-tone diffuse surfaces stay below.
      expect(profile.threshold).toBeGreaterThan(0.6);
      expect(profile.threshold).toBeLessThan(1.2);
    }
    expect(bloomProfile('high').strength).toBeGreaterThan(bloomProfile('low').strength);
    expect(bloomProfile('low').strength).toBeGreaterThanOrEqual(0.3);
  });

  it('falls back to the low profile for unknown quality values and returns a copy', () => {
    expect(bloomProfile('ultra')).toEqual(bloomProfile('low'));
    expect(bloomProfile(undefined)).toEqual(bloomProfile('low'));
    const copy = bloomProfile('low');
    copy.strength = 99;
    expect(BLOOM_PROFILES.low.strength).not.toBe(99);
  });
});

describe('ground-truth ambient occlusion configuration', () => {
  it('keeps AO enabled and clearly visible on the mobile-first low profile as well as high', () => {
    expect(Object.keys(AO_PROFILES).sort()).toEqual(['high', 'low']);
    for (const name of ['low', 'high']) {
      const ao = aoProfile(name);
      expect(ao).toEqual(AO_PROFILES[name]);
      // World-metre radius must be large enough to read at gameplay camera distances.
      expect(ao.radius).toBeGreaterThanOrEqual(1.2);
      expect(ao.radius).toBeLessThanOrEqual(2.5);
      // blendIntensity well above 1 deepens the occlusion so the difference is clearly visible.
      expect(ao.blendIntensity).toBeGreaterThanOrEqual(1.6);
      expect(ao.blendIntensity).toBeLessThanOrEqual(2.4);
      expect(ao.scale).toBeGreaterThanOrEqual(1.8);
      expect(ao.thickness).toBeGreaterThan(1.4);
      expect(ao.samples).toBeGreaterThanOrEqual(8);
      expect(ao.pdRings).toBeGreaterThanOrEqual(2);
      expect(ao.pdSamples).toBeGreaterThanOrEqual(8);
      expect(ao.resolutionScale).toBeGreaterThanOrEqual(0.5);
      expect(ao.resolutionScale).toBeLessThanOrEqual(1);
    }
    expect(aoProfile('high').resolutionScale).toBeGreaterThan(aoProfile('low').resolutionScale);
    expect(aoProfile('high').blendIntensity).toBeGreaterThan(aoProfile('low').blendIntensity);
    expect(aoProfile('unknown')).toEqual(aoProfile('low'));
  });

  it('keeps the page pipeline order render → AO → bloom → god rays → grade → tone-mapped output on a half-float MSAA target', () => {
    expect(POSTFX_PASS_ORDER).toEqual(['render', 'ao', 'bloom', 'godrays', 'grade', 'output']);
    expect(HDR_MSAA_SAMPLES).toBeGreaterThanOrEqual(2);
    expect(HDR_MSAA_SAMPLES).toBeLessThanOrEqual(4);
  });

  it('detects float render-target support and falls back safely without it', () => {
    const make = (names) => ({ extensions: { has: (name) => names.includes(name) } });
    expect(supportsHDRPostFX(make(['EXT_color_buffer_float']))).toBe(true);
    expect(supportsHDRPostFX(make(['EXT_color_buffer_half_float']))).toBe(true);
    expect(supportsHDRPostFX(make([]))).toBe(false);
    expect(supportsHDRPostFX({})).toBe(false);
    expect(supportsHDRPostFX(null)).toBe(false);
  });
});

describe('soft shadow quality profiles', () => {
  it('enables soft shadows for both low and high quality with a larger high-quality map', () => {
    expect(Object.keys(SHADOW_PROFILES).sort()).toEqual(['high', 'low']);
    expect(shadowProfile('low').mapSize).toBeGreaterThanOrEqual(1024);
    expect(shadowProfile('high').mapSize).toBeGreaterThan(shadowProfile('low').mapSize);
    expect(shadowProfile('high').mapSize).toBeLessThanOrEqual(4096);
    expect(shadowProfile('unknown')).toEqual(shadowProfile('low'));
  });
});

describe('render statistics with post-processing', () => {
  it('reports scene draw calls separately from AO/bloom full-screen passes', () => {
    const stats = summarizeRenderStats(
      { sceneCalls: 76, sceneTriangles: 49911, scenePoints: 550, sceneLines: 128 },
      { calls: 106, triangles: 55031 },
    );
    expect(stats).toEqual({
      sceneCalls: 76,
      sceneTriangles: 49911,
      scenePoints: 550,
      sceneLines: 128,
      totalCalls: 106,
      totalTriangles: 55031,
      postCalls: 30,
      postTriangles: 5120,
    });
    expect(stats.totalCalls).toBeGreaterThan(stats.sceneCalls);
    expect(stats.postCalls).toBeGreaterThan(0);
  });

  it('handles missing or inconsistent stats safely', () => {
    expect(summarizeRenderStats(null, null)).toEqual({
      sceneCalls: 0, sceneTriangles: 0, scenePoints: 0, sceneLines: 0,
      totalCalls: 0, totalTriangles: 0, postCalls: 0, postTriangles: 0,
    });
    const lower = summarizeRenderStats({ sceneCalls: 100, sceneTriangles: 500 }, { calls: 80, triangles: 10 });
    expect(lower.totalCalls).toBe(100);
    expect(lower.postCalls).toBe(0);
    expect(lower.postTriangles).toBe(0);
  });
});
