import { describe, it, expect, afterEach } from 'vitest';
import {
  PROCEDURAL_PATTERNS,
  patternWorldSize,
  TRIPLANAR_VERTEX_HEAD,
  TRIPLANAR_VERTEX_SAMPLE,
  TRIPLANAR_FRAGMENT_HEAD,
  TRIPLANAR_FRAGMENT_COLOR,
  displacementDiagnostics,
  displacementUniformFor,
  requestedDisplacementMode,
  setDisplacement,
} from '../../src/proceduralTextures.js';

afterEach(() => setDisplacement(true, 1));

describe('parallax-occlusion displacement mapping', () => {
  it('gives every textured pattern a plausible world-space depth well below its tile size', () => {
    for (const [name, def] of Object.entries(PROCEDURAL_PATTERNS)) {
      expect(typeof def.displace, `${name} displace`).toBe('number');
      expect(def.displace).toBeGreaterThan(0.004);
      expect(def.displace).toBeLessThan(0.08);
      expect(def.displace).toBeLessThan(patternWorldSize(name) * 0.05);
    }
    // Deep cobble gaps should read deeper than thin paving joints.
    expect(PROCEDURAL_PATTERNS.cobble.displace).toBeGreaterThan(PROCEDURAL_PATTERNS.paving.displace);
  });

  it('computes the view vector in triplanar coordinates for instanced and regular meshes', () => {
    expect(TRIPLANAR_VERTEX_HEAD).toContain('vTriView');
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('inverse( modelMatrix )');
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('vTriView = triCamLocal - triLocal.xyz');
    expect(TRIPLANAR_VERTEX_SAMPLE).toContain('vTriView = mat3( modelMatrix ) * ( triCamLocal - transformed )');
  });

  it('marches the height map along the view ray with a bounded mobile-friendly loop', () => {
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('uniform float triDisplace');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('uniform sampler2D triHeight');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('vec2 triParallax(');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('for ( int i = 0; i < 6; i++ )');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('texture2D( triHeight');
    expect(TRIPLANAR_FRAGMENT_HEAD).toContain('stepLen > 0.085');
    // All three triplanar axes must shift their own two coordinates.
    expect(TRIPLANAR_FRAGMENT_COLOR).toContain('triP.zy += triShift / triScale');
    expect(TRIPLANAR_FRAGMENT_COLOR).toContain('triP.xz += triShift / triScale');
    expect(TRIPLANAR_FRAGMENT_COLOR).toContain('triP.xy += triShift / triScale');
  });

  it('toggles displacement through shared uniforms without rebuilding materials', () => {
    const material = { userData: {} };
    const uniform = displacementUniformFor(material, 0.05);
    expect(uniform.value).toBeCloseTo(0.05, 6);

    setDisplacement(false);
    expect(uniform.value).toBe(0);
    expect(displacementDiagnostics().enabled).toBe(false);
    expect(displacementDiagnostics().patterns.cobble).toBe(0);

    setDisplacement(true, 2);
    expect(uniform.value).toBeCloseTo(0.1, 6);
    expect(displacementDiagnostics().enabled).toBe(true);
    expect(displacementDiagnostics().compiledMaterials).toBeGreaterThanOrEqual(1);
    // Recompiles reuse the same uniform object instead of piling up duplicates.
    expect(displacementUniformFor(material, 0.05)).toBe(uniform);
  });

  it('supports the ?displacement=off A/B switch', () => {
    expect(requestedDisplacementMode('?displacement=off')).toBe('off');
    expect(requestedDisplacementMode('?water=legacy&displacement=off')).toBe('off');
    expect(requestedDisplacementMode('')).toBe('full');
    expect(requestedDisplacementMode('?displacement=on')).toBe('full');
    expect(requestedDisplacementMode('?grade=off')).toBe('full');
  });
});
