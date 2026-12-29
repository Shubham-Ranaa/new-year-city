import { describe, it, expect } from 'vitest';
import {
  BLOOM_PROFILES,
  POSTFX_PASS_ORDER,
  HDR_MSAA_SAMPLES,
  bloomProfile,
  supportsHDRPostFX,
  summarizeRenderStats,
} from '../../src/postfx.js';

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

  it('keeps the page pipeline order render → bloom → tone-mapped output on a half-float MSAA target', () => {
    expect(POSTFX_PASS_ORDER).toEqual(['render', 'bloom', 'output']);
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

  it('reports scene draw calls separately from bloom full-screen passes', () => {
    const stats = summarizeRenderStats(
      { sceneCalls: 76, sceneTriangles: 49911, scenePoints: 550, sceneLines: 128 },
      { calls: 95, triangles: 53021 },
    );
    expect(stats).toEqual({
      sceneCalls: 76,
      sceneTriangles: 49911,
      scenePoints: 550,
      sceneLines: 128,
      totalCalls: 95,
      totalTriangles: 53021,
      bloomCalls: 19,
      bloomTriangles: 3110,
    });
    expect(stats.totalCalls).toBeGreaterThan(stats.sceneCalls);
    expect(stats.bloomCalls).toBeGreaterThan(0);
  });

  it('handles missing or inconsistent stats safely', () => {
    expect(summarizeRenderStats(null, null)).toEqual({
      sceneCalls: 0, sceneTriangles: 0, scenePoints: 0, sceneLines: 0,
      totalCalls: 0, totalTriangles: 0, bloomCalls: 0, bloomTriangles: 0,
    });
    const lower = summarizeRenderStats({ sceneCalls: 100, sceneTriangles: 500 }, { calls: 80, triangles: 10 });
    expect(lower.totalCalls).toBe(100);
    expect(lower.bloomCalls).toBe(0);
    expect(lower.bloomTriangles).toBe(0);
  });
});
