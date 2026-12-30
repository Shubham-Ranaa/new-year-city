import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  ATMOSPHERE_PROFILES,
  ATMOSPHERE_MODES,
  atmosphereProfile,
  requestedAtmosphereMode,
  sunScreenState,
  scatterMist,
  makeAtmosphereRng,
  LAMP_HEADS,
  GOD_RAYS_SHADER,
  createAtmosphere,
} from '../../src/atmosphere.js';
import { POSTFX_PASS_ORDER } from '../../src/postfx.js';

describe('atmosphere profiles and query flag', () => {
  it('defines full atmosphere profiles for low and high quality', () => {
    expect(Object.keys(ATMOSPHERE_PROFILES).sort()).toEqual(['high', 'low']);
    expect(ATMOSPHERE_MODES).toEqual(['full', 'off']);
    const low = atmosphereProfile('low');
    const high = atmosphereProfile('high');
    expect(low.godRays.samples).toBeGreaterThanOrEqual(8);
    expect(high.godRays.samples).toBeGreaterThan(low.godRays.samples);
    expect(high.godRays.weight).toBeGreaterThan(low.godRays.weight);
    expect(high.mist.count).toBeGreaterThan(low.mist.count);
    expect(high.halos.intensity).toBeGreaterThan(low.halos.intensity);
    expect(atmosphereProfile('ultra')).toEqual(low);
    expect(atmosphereProfile()).toEqual(low);
  });

  it('parses the atmosphere=off query flag', () => {
    expect(requestedAtmosphereMode('?atmosphere=off')).toBe('off');
    expect(requestedAtmosphereMode('?foo=1&atmosphere=off')).toBe('off');
    expect(requestedAtmosphereMode('?atmosphere=full')).toBe('full');
    expect(requestedAtmosphereMode('')).toBe('full');
    expect(requestedAtmosphereMode('nonsense')).toBe('full');
  });

  it('keeps god rays between bloom and tone-mapped output', () => {
    expect(POSTFX_PASS_ORDER).toEqual(['render', 'ao', 'bloom', 'godrays', 'grade', 'output']);
    expect(GOD_RAYS_SHADER.fragmentShader).toContain('uSunScreen');
    expect(GOD_RAYS_SHADER.fragmentShader).toContain('SAMPLES');
    expect(GOD_RAYS_SHADER.uniforms.tDiffuse).toBeTruthy();
    expect(GOD_RAYS_SHADER.uniforms.uBandTop).toBeTruthy();
    expect(GOD_RAYS_SHADER.defines.SAMPLES).toBeGreaterThanOrEqual(8);
  });
});

describe('sun projection for screen-space god rays', () => {
  const makeCamera = () => {
    const camera = new THREE.PerspectiveCamera(54, 1024 / 640, 0.1, 1600);
    camera.position.set(0, 2.66, 43.63);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
  };

  it('reports high visibility when the sun disk is inside the view', () => {
    const camera = makeCamera();
    const sun = new THREE.Vector3(0, 3, -100);
    const state = sunScreenState(camera, sun);
    expect(state.inFront).toBe(true);
    expect(state.visible).toBeGreaterThan(0.99);
    expect(state.u).toBeGreaterThan(0.4);
    expect(state.u).toBeLessThan(0.6);
    expect(state.v).toBeGreaterThan(0.4);
    expect(state.v).toBeLessThan(0.6);
  });

  it('fades to zero when the sun is behind the camera or far outside the frame', () => {
    const camera = makeCamera();
    const behind = sunScreenState(camera, new THREE.Vector3(0, 2, 300));
    expect(behind.inFront).toBe(false);
    expect(behind.visible).toBe(0);
    const farOutside = sunScreenState(camera, new THREE.Vector3(600, 4, -100));
    expect(farOutside.visible).toBe(0);
    const edge = sunScreenState(camera, new THREE.Vector3(140, 4, -100));
    expect(edge.visible).toBeGreaterThan(0);
    expect(edge.visible).toBeLessThan(1);
  });

  it('is safe without arguments', () => {
    const state = sunScreenState(null, null);
    expect(state).toEqual({ u: 0.5, v: 0.5, visible: 0, inFront: false });
  });
});

describe('lamp halos and shoreline mist', () => {
  it('places halo sprites on the 18 street lamps and 2 dock lamps', () => {
    expect(LAMP_HEADS).toHaveLength(20);
    for (const [x, y, z] of LAMP_HEADS) {
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      expect(y).toBeGreaterThan(3);
      expect(Math.hypot(x, z)).toBeGreaterThan(30);
    }
  });

  it('scatters deterministic shoreline mist around the island ring', () => {
    const mist = scatterMist(40, makeAtmosphereRng(31));
    expect(mist).toEqual(scatterMist(40, makeAtmosphereRng(31)));
    expect(mist).toHaveLength(40);
    for (const m of mist) {
      const r = Math.hypot(m.x, m.z);
      expect(r).toBeGreaterThanOrEqual(90);
      expect(r).toBeLessThanOrEqual(132);
      expect(m.y).toBeGreaterThan(0.5);
      expect(m.y).toBeLessThan(4);
      expect(m.alpha).toBeGreaterThan(0.5);
      expect(m.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('creates halo and mist layers with quality-scaled draw ranges and off toggle', () => {
    const scene = new THREE.Scene();
    const atmosphere = createAtmosphere({ scene, quality: 'low', mode: 'full' });
    expect(scene.getObjectByName('atmosphere-halos')).toBeTruthy();
    expect(scene.getObjectByName('atmosphere-mist')).toBeTruthy();
    let diag = atmosphere.diagnostics();
    expect(diag.mode).toBe('full');
    expect(diag.halos.count).toBe(LAMP_HEADS.length);
    expect(diag.mist.count).toBe(ATMOSPHERE_PROFILES.low.mist.count);
    expect(atmosphere.halos.geometry.drawRange.count).toBe(LAMP_HEADS.length);

    atmosphere.update(0.016, 2.4, 0.9, false);
    expect(atmosphere.haloMaterial.uniforms.uNight.value).toBe(0.9);
    expect(atmosphere.godRaysStrength(1)).toBeGreaterThan(atmosphere.godRaysStrength(0.2));
    expect(atmosphere.godRaysStrength(0)).toBe(0);
    // Night weakens the sunset shafts.
    atmosphere.update(0.016, 2.5, 0.95, false);
    const dusk = atmosphere.godRaysStrength(1);
    atmosphere.update(0.016, 2.6, 0.3, false);
    expect(atmosphere.godRaysStrength(1)).toBeGreaterThan(dusk);

    atmosphere.setQuality('high');
    diag = atmosphere.diagnostics();
    expect(diag.quality).toBe('high');
    expect(diag.mist.count).toBe(ATMOSPHERE_PROFILES.high.mist.count);
    expect(diag.godRays.samples).toBeGreaterThan(ATMOSPHERE_PROFILES.low.godRays.samples);

    atmosphere.setEnabled(false);
    expect(atmosphere.diagnostics().mode).toBe('off');
    expect(atmosphere.halos.visible).toBe(false);
    expect(atmosphere.mist.visible).toBe(false);
    expect(atmosphere.godRaysStrength(1)).toBe(0);
    expect(atmosphere.halos.geometry.drawRange.count).toBe(0);

    atmosphere.setEnabled(true);
    expect(atmosphere.halos.visible).toBe(true);
    expect(atmosphere.godRaysStrength(1)).toBeGreaterThan(0);
  });
});
