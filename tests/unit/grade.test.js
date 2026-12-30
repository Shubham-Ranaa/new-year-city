import { describe, it, expect } from 'vitest';
import {
  GRADE_PROFILES,
  GRADE_MODES,
  gradeProfile,
  requestedGradeMode,
  GRADE_SHADER,
  applyGradeProfile,
  setGradeNight,
  setGradeAspect,
  gradeDiagnostics,
} from '../../src/grade.js';
import {
  NIGHTFALL_KEYS,
  NIGHTFALL_PHASES,
  nightfallPhase,
  nightfallTarget,
  requestedNightfallOverride,
} from '../../src/tower.js';

const mockPass = () => ({ uniforms: structuredClone(GRADE_SHADER.uniforms) });

describe('colour grade profiles and query flag', () => {
  it('defines cinematic grade profiles for low and high quality', () => {
    expect(Object.keys(GRADE_PROFILES).sort()).toEqual(['high', 'low']);
    expect(GRADE_MODES).toEqual(['on', 'off']);
    for (const name of ['low', 'high']) {
      const g = gradeProfile(name);
      expect(g.saturation).toBeGreaterThan(1.05);
      expect(g.saturation).toBeLessThan(1.4);
      expect(g.contrast).toBeGreaterThan(1.03);
      expect(g.contrast).toBeLessThan(1.3);
      expect(g.vignette).toBeGreaterThan(0.2);
      expect(g.vignette).toBeLessThan(0.6);
      expect(g.warmth).toBeGreaterThan(0.03);
    }
    expect(gradeProfile('high').saturation).toBeGreaterThan(gradeProfile('low').saturation);
    expect(gradeProfile('high').vignette).toBeGreaterThan(gradeProfile('low').vignette);
    expect(gradeProfile('ultra')).toEqual(gradeProfile('low'));
  });

  it('parses the grade=off query flag', () => {
    expect(requestedGradeMode('?grade=off')).toBe('off');
    expect(requestedGradeMode('?grade=on')).toBe('on');
    expect(requestedGradeMode('')).toBe('on');
    expect(requestedGradeMode('nonsense')).toBe('on');
  });

  it('ships a linear HDR shader with night-aware split tone and vignette', () => {
    expect(GRADE_SHADER.fragmentShader).toContain('uNight');
    expect(GRADE_SHADER.fragmentShader).toContain('smoothstep');
    expect(GRADE_SHADER.fragmentShader).toContain('uVignette');
    expect(GRADE_SHADER.uniforms.tDiffuse).toBeTruthy();
    expect(GRADE_SHADER.uniforms.uSaturation).toBeTruthy();
    expect(GRADE_SHADER.uniforms.uAspect).toBeTruthy();
  });

  it('applies profile, night, aspect and diagnostics to a ShaderPass', () => {
    const pass = mockPass();
    applyGradeProfile(pass, gradeProfile('high'));
    expect(pass.uniforms.uSaturation.value).toBe(GRADE_PROFILES.high.saturation);
    expect(pass.uniforms.uContrast.value).toBe(GRADE_PROFILES.high.contrast);
    expect(pass.uniforms.uVignette.value).toBe(GRADE_PROFILES.high.vignette);
    expect(pass.uniforms.uWarmth.value).toBe(GRADE_PROFILES.high.warmth);
    setGradeNight(pass, 0.93);
    expect(pass.uniforms.uNight.value).toBe(0.93);
    setGradeNight(pass, 5);
    expect(pass.uniforms.uNight.value).toBe(1);
    setGradeNight(pass, NaN);
    expect(pass.uniforms.uNight.value).toBe(0.58);
    setGradeAspect(pass, 390, 844);
    expect(pass.uniforms.uAspect.value).toBeCloseTo(390 / 844, 5);
    setGradeAspect(pass, 0, 0);
    expect(pass.uniforms.uAspect.value).toBeCloseTo(390 / 844, 5);
    const diagnostics = gradeDiagnostics(pass, { enabled: true, quality: 'high' });
    expect(diagnostics.enabled).toBe(true);
    expect(diagnostics.saturation).toBe(GRADE_PROFILES.high.saturation);
    expect(diagnostics.aspect).toBeCloseTo(390 / 844, 2);
  });
});

describe('night falls according to the New Delhi clock', () => {
  // IST is UTC+5:30: 12:00 UTC → 17:30 IST (night falling), 18:30 UTC → 00:00 IST (deep night).
  const ist = (hour, minute = 0) => new Date(Date.UTC(2026, 11, 30, 0, 0, 0) + (hour - 5.5) * 3600000 + minute * 60000);

  it('defines a monotonic evening ramp toward deep night', () => {
    expect(NIGHTFALL_KEYS.length).toBeGreaterThanOrEqual(8);
    expect(NIGHTFALL_PHASES).toEqual(['day', 'dawn', 'night', 'night-falls']);
    const evening = [16.5, 17, 18, 18.5, 19.75, 21, 22.5, 24].map((h) => nightfallTarget(ist(h)).night);
    for (let i = 1; i < evening.length; i += 1) expect(evening[i]).toBeGreaterThan(evening[i - 1]);
    expect(evening[0]).toBeGreaterThan(0.35);
    expect(evening[evening.length - 1]).toBeGreaterThan(0.9);
  });

  it('reads sunset, night-falls, deep night and daytime from IST', () => {
    const afternoon = nightfallTarget(ist(13));
    expect(afternoon.phase).toBe('day');
    expect(afternoon.night).toBeLessThan(0.4);
    expect(afternoon.night).toBeGreaterThan(0.2);
    expect(afternoon.hour).toBeCloseTo(13, 2);

    const dusk = nightfallTarget(ist(18, 30));
    expect(dusk.phase).toBe('night-falls');
    expect(dusk.night).toBeCloseTo(0.58, 1);

    const lateEvening = nightfallTarget(ist(21));
    expect(lateEvening.phase).toBe('night');
    expect(lateEvening.night).toBeGreaterThan(0.8);

    const midnight = nightfallTarget(ist(0, 10));
    expect(midnight.phase).toBe('night');
    expect(midnight.night).toBeGreaterThan(0.93);

    const dawn = nightfallTarget(ist(5, 30));
    expect(dawn.phase).toBe('dawn');
    expect(dawn.night).toBeLessThan(0.85);
    expect(dawn.night).toBeGreaterThan(0.5);
  });

  it('is smooth and bounded between keyframes', () => {
    for (let h = 0; h < 24; h += 0.25) {
      const state = nightfallTarget(ist(h));
      expect(state.night).toBeGreaterThanOrEqual(0.29);
      expect(state.night).toBeLessThanOrEqual(0.96);
      expect(NIGHTFALL_PHASES).toContain(state.phase);
    }
    // No jump larger than ~0.08 between 15-minute samples (dawn is the steepest ramp).
    for (let h = 0; h < 23.75; h += 0.25) {
      const a = nightfallTarget(ist(h)).night;
      const b = nightfallTarget(ist(h + 0.25)).night;
      expect(Math.abs(b - a)).toBeLessThan(0.08);
    }
    expect(nightfallPhase(12)).toBe('day');
    expect(nightfallPhase(18)).toBe('night-falls');
    expect(nightfallPhase(22)).toBe('night');
    expect(nightfallPhase(1)).toBe('night');
    expect(nightfallPhase(5.5)).toBe('dawn');
  });

  it('parses the nightfall query override and rejects invalid values', () => {
    expect(requestedNightfallOverride('?nightfall=0.93')).toBe(0.93);
    expect(requestedNightfallOverride('?nightfall=0')).toBe(0);
    expect(requestedNightfallOverride('?nightfall=1')).toBe(1);
    expect(requestedNightfallOverride('?nightfall=1.2')).toBeNull();
    expect(requestedNightfallOverride('?nightfall=-0.3')).toBeNull();
    expect(requestedNightfallOverride('?nightfall=abc')).toBeNull();
    expect(requestedNightfallOverride('')).toBeNull();
  });
});
