import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  SUN_DIRECTION,
  SKY_SUN_DIRECTION,
  ENVIRONMENT_SIZE,
  ENVIRONMENT_NIGHT,
  skyFragment,
  environmentIntensity,
  environmentSize,
  createSkyMaterial,
  createSkyEnvironment,
} from '../../src/environment.js';

describe('procedural HDRI sky and image-based lighting', () => {
  it('keeps the environment probe strength clearly visible from sunset through midnight', () => {
    expect(environmentIntensity(ENVIRONMENT_NIGHT)).toBeGreaterThanOrEqual(0.85);
    expect(environmentIntensity(0)).toBeGreaterThan(environmentIntensity(ENVIRONMENT_NIGHT));
    expect(environmentIntensity(ENVIRONMENT_NIGHT)).toBeGreaterThan(environmentIntensity(1));
    // Never zero: midnight still gets cool sky reflections from the probe.
    expect(environmentIntensity(1)).toBeGreaterThanOrEqual(0.5);
    expect(environmentIntensity(Number.NaN)).toBe(environmentIntensity(ENVIRONMENT_NIGHT));
    expect(environmentIntensity(-5)).toBe(environmentIntensity(0));
    expect(environmentIntensity(5)).toBe(environmentIntensity(1));
  });

  it('uses a direction normalised toward the visible sunset disk and matching PMREM sizes', () => {
    expect(SUN_DIRECTION).toHaveLength(3);
    expect(SKY_SUN_DIRECTION.length()).toBeCloseTo(1, 5);
    // Sunset disk sits behind the town (north-west) and low over the horizon.
    expect(SKY_SUN_DIRECTION.x).toBeLessThan(0);
    expect(SKY_SUN_DIRECTION.z).toBeLessThan(0);
    expect(SKY_SUN_DIRECTION.y).toBeGreaterThan(0);
    expect(SKY_SUN_DIRECTION.y).toBeLessThan(0.3);
    expect(environmentSize('high')).toBeGreaterThan(environmentSize('low'));
    expect(environmentSize('unknown')).toBe(ENVIRONMENT_SIZE.low);
  });

  it('defines sunset clouds, sun halo and ground bounce for the sky shader', () => {
    expect(skyFragment).toContain('skyFbm');
    expect(skyFragment).toContain('cloudMask');
    expect(skyFragment).toContain('uSunDir');
    expect(skyFragment).toContain('groundColor');
    // HDR sun core is only baked into the environment probe, not the dome.
    expect(skyFragment).toContain('ENV_MAP');
    const dome = createSkyMaterial({ night: 0.44 });
    expect(dome.uniforms.uNight.value).toBe(0.44);
    expect(dome.uniforms.uSunDir.value.x).toBeCloseTo(SKY_SUN_DIRECTION.x, 5);
    expect(dome.defines.ENV_MAP).toBeUndefined();
    expect(dome.side).toBe(THREE.BackSide);
    const probe = createSkyMaterial({ night: 0.44, envMap: true });
    expect(probe.defines.ENV_MAP).toBe('');
  });

  it('returns null instead of throwing when WebGL2/PMREM is unavailable', () => {
    expect(createSkyEnvironment(null)).toBeNull();
    expect(createSkyEnvironment({ capabilities: { isWebGL2: false } })).toBeNull();
  });
});
