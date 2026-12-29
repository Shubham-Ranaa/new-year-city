import { describe, it, expect } from 'vitest';
import {
  PROCEDURAL_PATTERNS,
  TEXTURE_SIZE,
  sampleProceduralPattern,
  patternWorldSize,
  TRIPLANAR_VERTEX_SAMPLE,
  TRIPLANAR_FRAGMENT_HEAD,
  TRIPLANAR_FRAGMENT_BUMP,
  computeTint,
} from '../../src/proceduralTextures.js';

// Patterns return [shade, rough, height] or colour-varied [r, g, b, rough, height].
function channels(sample) {
  return sample.length === 5 ? sample : [sample[0], sample[0], sample[0], sample[1], sample[2]];
}

describe('procedural PBR-ready material maps', () => {
  it('registers all shared island surface patterns with usable world scales', () => {
    expect(Object.keys(PROCEDURAL_PATTERNS).sort()).toEqual([
      'cobble', 'foliage', 'grass', 'metal', 'paving', 'plaster', 'roof', 'sand', 'stone', 'wood',
    ]);
    for (const [name, def] of Object.entries(PROCEDURAL_PATTERNS)) {
      expect(def.name).toBe(name);
      expect(def.scale).toBeGreaterThan(0);
      expect(def.bump).toBeGreaterThan(0);
      expect(patternWorldSize(name)).toBeCloseTo(1 / def.scale);
    }
    expect(TEXTURE_SIZE).toBeGreaterThanOrEqual(128);
  });

  it('keeps colour, roughness and height samples finite and in range', () => {
    for (const name of Object.keys(PROCEDURAL_PATTERNS)) {
      for (let y = 0; y < 16; y += 1) {
        for (let x = 0; x < 16; x += 1) {
          const sample = channels(sampleProceduralPattern(name, x / 16 + 0.0123, y / 16 + 0.0456));
          expect(sample).toHaveLength(5);
          for (const value of sample) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('gives grass and foliage strong colour-varied detail instead of flat grey noise', () => {
    for (const name of ['grass', 'foliage']) {
      const minimum = [1, 1, 1];
      const maximum = [0, 0, 0];
      const ratios = [];
      for (let y = 0; y < 48; y += 1) {
        for (let x = 0; x < 48; x += 1) {
          const sample = sampleProceduralPattern(name, (x + 0.5) / 48, (y + 0.5) / 48);
          expect(sample).toHaveLength(5);
          for (let channel = 0; channel < 3; channel += 1) {
            minimum[channel] = Math.min(minimum[channel], sample[channel]);
            maximum[channel] = Math.max(maximum[channel], sample[channel]);
          }
          ratios.push(sample[0] / Math.max(0.01, sample[1]));
        }
      }
      for (let channel = 0; channel < 3; channel += 1) {
        expect(maximum[channel] - minimum[channel], `${name} channel ${channel} range`).toBeGreaterThan(0.3);
      }
      // Warm dry leaves/tips versus cool lush areas shift the red/green ratio clearly.
      expect(Math.max(...ratios) - Math.min(...ratios), `${name} hue variation`).toBeGreaterThan(0.15);
      expect(PROCEDURAL_PATTERNS[name].bump).toBeGreaterThanOrEqual(3.5);
    }
  });

  it('tiles seamlessly across both texture edges for every pattern', () => {
    const epsilon = 0.003;
    for (const name of Object.keys(PROCEDURAL_PATTERNS)) {
      let maxU = 0;
      let maxV = 0;
      for (let i = 0; i < 24; i += 1) {
        const t = i / 24;
        const left = channels(sampleProceduralPattern(name, epsilon, t));
        const right = channels(sampleProceduralPattern(name, 1 - epsilon, t));
        const top = channels(sampleProceduralPattern(name, t, epsilon));
        const bottom = channels(sampleProceduralPattern(name, t, 1 - epsilon));
        for (let channel = 0; channel < 5; channel += 1) {
          maxU = Math.max(maxU, Math.abs(left[channel] - right[channel]));
          maxV = Math.max(maxV, Math.abs(top[channel] - bottom[channel]));
        }
      }
      // Wrapped seams can still differ slightly across a single tile feature edge
      // (e.g. a plank butt joint), but never like an unwrapped discontinuity.
      expect(maxU, `${name} U seam`).toBeLessThan(0.25);
      expect(maxV, `${name} V seam`).toBeLessThan(0.25);
    }
  });

  it('returns a flat finite RGB tint triple, never nested arrays that blacken materials', () => {
    // computeTint receives linear-light channel sums (0..1 per sample), not bytes.
    const tint = computeTint([1.152, 1.28, 1.44], 1.6);
    expect(Array.isArray(tint)).toBe(true);
    expect(tint).toHaveLength(3);
    for (const value of tint) {
      expect(typeof value).toBe('number');
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(1.6);
    }
    expect(tint.some((value) => Array.isArray(value))).toBe(false);
    expect(computeTint([0, 0, 0], 0)).toEqual([1.6, 1.6, 1.6]);
    expect(tint[0]).toBeCloseTo(1.3889, 3);
    expect(tint[0]).toBeGreaterThan(tint[2]);
  });

  it('is deterministic and supports both instanced and regular meshes in the triplanar shader', () => {
    for (const name of Object.keys(PROCEDURAL_PATTERNS)) {
      const reference = sampleProceduralPattern(name, 0.321, 0.777);
      const repeat = sampleProceduralPattern(name, 0.321, 0.777);
      const wrapped = sampleProceduralPattern(name, 1.321, -0.223);
      for (let channel = 0; channel < reference.length; channel += 1) {
        expect(repeat[channel]).toBe(reference[channel]);
        expect(wrapped[channel]).toBeCloseTo(reference[channel], 10);
      }
    }
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('instanceMatrix');
    // Non-instanced terrain/plaza meshes need model scale so units are metres.
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('mat3( modelMatrix )');
    // Rotated faces (roads rotated -90° on X) need normals rotated into world axes.
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('mat3( modelMatrix ) * triN');
    // Bump basis must match the coordinate frame of each sampling path.
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('mat3( viewMatrix )');
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('vTriBasis');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('triColor');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('triRough');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('triHeight');
    expect(TRIPLANAR_FRAGMENT_BUMP).toContain('triBump');
    expect(() => sampleProceduralPattern('missing', 0, 0)).toThrow(/Unknown procedural pattern/);
    expect(() => patternWorldSize('missing')).toThrow(/Unknown procedural pattern/);
  });
});
