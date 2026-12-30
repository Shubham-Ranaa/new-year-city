import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  PARTICLE_PROFILES,
  BURST_KINDS,
  particleProfile,
  requestedParticlesMode,
  makeRng,
  fireflyAlpha,
  scatterFireflies,
  scatterPetals,
  scatterMotes,
  burstVelocity,
  IslandParticles,
} from '../../src/particles.js';

describe('particle profiles and seeds', () => {
  it('scales counts with quality and defaults unknown values to low', () => {
    expect(Object.keys(PARTICLE_PROFILES).sort()).toEqual(['high', 'low']);
    const low = particleProfile('low');
    const high = particleProfile('high');
    expect(high.fireflies).toBeGreaterThan(low.fireflies);
    expect(high.petals).toBeGreaterThan(low.petals);
    expect(high.motes).toBeGreaterThan(low.motes);
    expect(high.burstMax).toBeGreaterThan(low.burstMax);
    expect(particleProfile('ultra')).toEqual(low);
    expect(particleProfile()).toEqual(low);
  });

  it('parses the particles=off query flag', () => {
    expect(requestedParticlesMode('?particles=off')).toBe('off');
    expect(requestedParticlesMode('?foo=1&particles=off')).toBe('off');
    expect(requestedParticlesMode('?particles=on')).toBe('on');
    expect(requestedParticlesMode('')).toBe('on');
    expect(requestedParticlesMode('nonsense')).toBe('on');
  });

  it('produces deterministic sequences from the same seed', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    const c = makeRng(43);
    expect(a()).toBe(b());
    expect(makeRng(42)()).not.toBe(c());
  });

  it('glows fireflies brighter at night and keeps alpha normalized', () => {
    expect(fireflyAlpha(0.93, 1)).toBeGreaterThan(fireflyAlpha(0.2, 1));
    expect(fireflyAlpha(0.58, 1)).toBeGreaterThan(fireflyAlpha(0.58, 0.1));
    expect(fireflyAlpha(5, 2)).toBeLessThanOrEqual(1);
    expect(fireflyAlpha(-1, -1)).toBeGreaterThanOrEqual(0);
    expect(fireflyAlpha(NaN, NaN)).toBeGreaterThan(0);
  });

  it('scatters fireflies, petals and motes deterministically within the island bounds', () => {
    const fliesA = scatterFireflies(40, makeRng(7));
    const fliesB = scatterFireflies(40, makeRng(7));
    expect(fliesA).toEqual(fliesB);
    expect(fliesA).toHaveLength(40);
    for (const f of fliesA) {
      expect(Math.hypot(f.x, f.z)).toBeLessThan(80);
      expect(f.y).toBeGreaterThan(0.5);
      expect(f.orbit).toBeLessThan(2.2);
      expect(f.color).toHaveLength(3);
    }

    const petalsA = scatterPetals(50, makeRng(9));
    expect(petalsA).toEqual(scatterPetals(50, makeRng(9)));
    expect(petalsA.some((p) => p.town)).toBe(true);
    expect(petalsA.some((p) => !p.town)).toBe(true);
    for (const p of petalsA) {
      expect(p.y).toBeGreaterThan(1);
      expect(p.fall).toBeGreaterThan(0);
    }

    const motes = scatterMotes(30, makeRng(13));
    expect(motes).toEqual(scatterMotes(30, makeRng(13)));
    for (const m of motes) {
      expect(Math.abs(m.x)).toBeLessThanOrEqual(32);
      expect(m.z).toBeGreaterThanOrEqual(-14);
      expect(m.z).toBeLessThanOrEqual(54);
      expect(m.y).toBeGreaterThan(0.5);
    }
  });

  it('builds deterministic reaction bursts that differ by kind', () => {
    for (const kind of Object.keys(BURST_KINDS)) {
      const a = burstVelocity(kind, 3, 20);
      expect(a).toEqual(burstVelocity(kind, 3, 20));
      expect(a.every((v) => Number.isFinite(v))).toBe(true);
      const b = burstVelocity(kind, 4, 20);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(0.01);
    }
    const heart = burstVelocity('heart', 5, 20);
    expect(heart[1]).toBeGreaterThan(0);
    expect(burstVelocity('unknown', 1, 10)).toHaveLength(3);
  });
});

describe('IslandParticles layers', () => {
  it('writes animated firefly, mote and petal positions into draw ranges', () => {
    const scene = new THREE.Scene();
    const particles = new IslandParticles({ scene, quality: 'low', mode: 'on' });
    expect(scene.children.filter((c) => c.name.startsWith('particles-'))).toHaveLength(4);
    particles.update(0.016, 1.2, 0.7, false, 'low');
    const low = particles.diagnostics();
    expect(low.mode).toBe('ambient+bursts');
    expect(low.layers).toBe(4);
    expect(low.fireflies).toBe(PARTICLE_PROFILES.low.fireflies);
    expect(particles.fireflyLayer.geometry.drawRange.count).toBe(PARTICLE_PROFILES.low.fireflies);
    expect(particles.petalLayer.geometry.drawRange.count).toBe(PARTICLE_PROFILES.low.petals);
    expect(particles.moteLayer.geometry.drawRange.count).toBe(PARTICLE_PROFILES.low.motes);

    // Fireflies: finite positions with nonzero alpha (night glow).
    const positions = particles.fireflyLayer.positions;
    const alphas = particles.fireflyLayer.alphas;
    for (let i = 0; i < low.fireflies; i += 1) {
      expect(Number.isFinite(positions[i * 3])).toBe(true);
      expect(Number.isFinite(positions[i * 3 + 1])).toBe(true);
      expect(alphas[i]).toBeGreaterThan(0);
      expect(alphas[i]).toBeLessThanOrEqual(1.1);
    }
    // Petals have non-zero size and rotation; motes have HDR colors.
    expect(particles.petalLayer.sizes[0]).toBeGreaterThan(0.05);
    expect(particles.moteLayer.colors[0]).toBeGreaterThan(1);

    // Switching quality raises the active draw ranges; high capacity already allocated.
    particles.update(0.016, 1.3, 0.7, false, 'high');
    expect(particles.fireflyLayer.geometry.drawRange.count).toBe(PARTICLE_PROFILES.high.fireflies);
    expect(particles.petalLayer.geometry.drawRange.count).toBe(PARTICLE_PROFILES.high.petals);
    expect(particles.diagnostics().quality).toBe('high');
  });

  it('spawns reaction bursts that live, fade and expire', () => {
    const particles = new IslandParticles({ scene: new THREE.Scene(), quality: 'low', mode: 'on' });
    const spawned = particles.burst('heart', { x: 1, y: 2, z: 3 }, { role: 'send' });
    expect(spawned).toBe(BURST_KINDS.heart.count);
    expect(particles.diagnostics().bursts).toBe(spawned);
    particles.update(0.05, 0.2, 0.6, false, 'low');
    expect(particles.burstLayer.geometry.drawRange.count).toBe(spawned);
    const burstPos = particles.burstLayer.positions;
    expect(Math.abs(burstPos[0] - 1)).toBeLessThan(1.5);
    expect(burstPos[1]).toBeGreaterThan(1.5);
    // Replies use fewer particles than the initial send.
    const replyCount = particles.burst('sparkle', { x: 0, y: 2, z: 0 }, { role: 'reply' });
    expect(replyCount).toBeLessThan(BURST_KINDS.sparkle.count);
    expect(replyCount).toBeGreaterThan(0);
    // Advance far past every lifetime: all bursts expire and the layer empties.
    for (let i = 0; i < 8; i += 1) particles.update(0.5, 1 + i * 0.5, 0.6, false, 'low');
    expect(particles.diagnostics().bursts).toBe(0);
    expect(particles.burstLayer.geometry.drawRange.count).toBe(0);
  });

  it('respects particles=off and reduced motion', () => {
    const off = new IslandParticles({ scene: new THREE.Scene(), quality: 'low', mode: 'off' });
    expect(off.diagnostics().mode).toBe('off');
    expect(off.diagnostics().layers).toBe(0);
    expect(off.burst('heart', { x: 0, y: 1, z: 0 })).toBe(0);
    off.update(0.016, 1, 0.7, false, 'low');
    expect(off.fireflyLayer.geometry.drawRange.count).toBe(0);
    expect(off.fireflyLayer.points.visible).toBe(false);

    const calm = new IslandParticles({ scene: new THREE.Scene(), quality: 'low', mode: 'on' });
    const active = new IslandParticles({ scene: new THREE.Scene(), quality: 'low', mode: 'on' });
    calm.update(0.1, 5, 0.7, true, 'low');
    active.update(0.1, 5, 0.7, false, 'low');
    // Reduced motion advances the simulation slower but still shows particles.
    expect(calm.diagnostics().fireflies).toBeGreaterThan(0);
    expect(calm.time).toBeLessThan(active.time);
    expect(calm.fireflyLayer.alphas[0]).toBeGreaterThan(0);
  });
});
