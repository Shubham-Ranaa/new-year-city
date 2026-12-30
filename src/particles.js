import * as THREE from 'three';

/**
 * Ambient island life + reaction bursts.
 *
 * Four point-sprite layers share two materials (one additive glow shader for
 * fireflies/motes/bursts, one soft petal shader with rotation):
 *   - fireflies drifting over the lawns and trees, glowing stronger at night,
 *   - soft petals falling from the trees and drifting over the plaza,
 *   - warm dust motes sparkling in the sunset air,
 *   - short-lived bursts when a live reaction is sent (hearts/sparkles/...).
 *
 * Counts scale with the quality profile; draw calls stay constant (4 Points).
 * `?particles=off` hides every layer for same-build A/B screenshots.
 */

export const PARTICLE_PROFILES = Object.freeze({
  low: Object.freeze({ fireflies: 110, petals: 72, motes: 110, burstMax: 96, intensity: 0.9 }),
  high: Object.freeze({ fireflies: 190, petals: 130, motes: 170, burstMax: 160, intensity: 1.05 }),
});

/** Inner tree ring coordinates (island.js `makeTrees`), used to seed falling petals. */
export const PARTICLE_TREES = Object.freeze([
  Object.freeze([-21, 29]), Object.freeze([-28, 32]), Object.freeze([-43, 25]), Object.freeze([-44, 0]),
  Object.freeze([-51, -14]), Object.freeze([25, 32]), Object.freeze([34, 25]), Object.freeze([37, 16]),
  Object.freeze([39, -14]), Object.freeze([24, -37]), Object.freeze([-19, -39]), Object.freeze([-32, -32]),
]);

export const BURST_KINDS = Object.freeze({
  heart: Object.freeze({ color: Object.freeze([2.1, 0.72, 1.0]), count: 26, speed: 1.8, spread: 0.9, gravity: -0.45, life: 1.9 }),
  smile: Object.freeze({ color: Object.freeze([2.0, 1.5, 0.78]), count: 20, speed: 1.2, spread: 0.8, gravity: -0.35, life: 1.7 }),
  sparkle: Object.freeze({ color: Object.freeze([2.4, 2.0, 1.0]), count: 30, speed: 2.6, spread: 1.5, gravity: 1.2, life: 1.5 }),
  dance: Object.freeze({ color: Object.freeze([1.1, 1.6, 2.35]), count: 24, speed: 1.5, spread: 1.0, gravity: -0.5, life: 1.8 }),
});

export function particleProfile(quality = 'low') {
  return { ...PARTICLE_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

/** `?particles=off` disables all layers (same-build A/B comparisons). */
export function requestedParticlesMode(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    return new URLSearchParams(search).get('particles') === 'off' ? 'off' : 'on';
  } catch {
    return 'on';
  }
}

/** Small deterministic LCG so tests and screenshots stay stable. */
export function makeRng(seed = 20260101) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Fireflies glow more as night falls and while their blink is bright. */
export function fireflyAlpha(night = 0.58, blink = 1) {
  const n = Math.min(1, Math.max(0, Number.isFinite(night) ? night : 0.58));
  const b = Math.min(1, Math.max(0, Number.isFinite(blink) ? blink : 1));
  return (0.3 + n * 0.7) * (0.3 + 0.7 * b * b);
}

/** Deterministic scattering of fireflies over the lawns, avoiding the open sea. */
export function scatterFireflies(count, rng = makeRng(11)) {
  const list = [];
  const palette = [[1.9, 1.42, 0.46], [1.35, 1.82, 0.6], [1.85, 1.12, 0.42], [1.68, 1.52, 0.6]];
  for (let i = 0; i < count; i += 1) {
    const angle = rng() * Math.PI * 2;
    // Bias toward the town and inner lawns where the camera spends its time.
    const radius = 5 + Math.pow(rng(), 1.25) * 38;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    list.push({
      x, z,
      y: 0.8 + rng() * (radius > 30 ? 3.6 : 2.4),
      orbit: 0.4 + rng() * 1.25,
      speed: 0.22 + rng() * 0.45,
      phase: rng() * Math.PI * 2,
      blinkSpeed: 0.7 + rng() * 1.5,
      blinkPhase: rng() * Math.PI * 2,
      size: 0.17 + rng() * 0.11,
      color: palette[i % palette.length],
    });
  }
  return list;
}

/** Deterministic petals: a share drifts over the plaza, the rest falls from tree canopies. */
export function scatterPetals(count, rng = makeRng(29), trees = PARTICLE_TREES) {
  const colors = [[1.0, 0.62, 0.72], [1.0, 0.8, 0.62], [0.96, 0.56, 0.52], [0.9, 0.74, 0.92]];
  const list = [];
  for (let i = 0; i < count; i += 1) {
    const town = i % 5 < 2;
    let x, y, z;
    if (town) {
      x = -26 + rng() * 52;
      z = 2 + rng() * 46;
      y = 3.2 + rng() * 8.2;
    } else {
      const tree = trees[Math.floor(rng() * trees.length)] ?? trees[0];
      x = tree[0] + (rng() - 0.5) * 3.4;
      z = tree[1] + (rng() - 0.5) * 3.4;
      y = 4.2 + rng() * 2.6;
    }
    list.push({
      x, y, z, town,
      fall: 0.5 + rng() * 0.55,
      sway: 0.45 + rng() * 1.05,
      swaySpeed: 0.55 + rng() * 0.85,
      phase: rng() * Math.PI * 2,
      driftX: -0.35 + rng() * 0.7,
      driftZ: -0.3 + rng() * 0.5,
      rot: rng() * Math.PI * 2,
      rotSpeed: (rng() - 0.5) * 2.6,
      size: 0.16 + rng() * 0.12,
      color: colors[i % colors.length],
    });
  }
  return list;
}

/** Deterministic warm dust motes floating in the air around the town. */
export function scatterMotes(count, rng = makeRng(47)) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    list.push({
      x: -22 + rng() * 44,
      y: 0.8 + rng() * 9.4,
      z: -8 + rng() * 54,
      orbit: 0.7 + rng() * 1.8,
      speed: 0.16 + rng() * 0.3,
      phase: rng() * Math.PI * 2,
      twinkleSpeed: 0.6 + rng() * 1.6,
      twinklePhase: rng() * Math.PI * 2,
      size: 0.085 + rng() * 0.06,
      color: i % 3 === 0 ? [1.9, 1.62, 1.05] : [1.7, 1.42, 0.95],
    });
  }
  return list;
}

/** Deterministic burst direction for index i of count for a reaction kind. */
export function burstVelocity(kind, index, count) {
  const spec = BURST_KINDS[kind] ?? BURST_KINDS.sparkle;
  const n = Math.max(1, count);
  const theta = (index / n) * Math.PI * 2;
  const band = ((index * 37) % 101) / 100;
  let x, y, z;
  if (kind === 'heart') {
    x = Math.cos(theta) * 0.62;
    y = 0.72 + band * 0.55;
    z = Math.sin(theta) * 0.42;
  } else if (kind === 'sparkle') {
    const phi = Math.acos(1 - 2 * (index + 0.5) / n);
    x = Math.sin(phi) * Math.cos(theta);
    y = Math.cos(phi) * 0.9 + 0.1;
    z = Math.sin(phi) * Math.sin(theta);
  } else if (kind === 'dance') {
    x = Math.cos(theta * 1.6 + band * 3.2) * 0.55;
    y = 0.55 + band * 0.85;
    z = Math.sin(theta * 1.6 + band * 3.2) * 0.55;
  } else {
    x = Math.cos(theta) * 0.5;
    y = 0.65 + band * 0.6;
    z = Math.sin(theta) * 0.5;
  }
  return [x * spec.spread, y * spec.spread, z * spec.spread];
}

const POINT_VERTEX = `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  attribute float aRot;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;
  void main(){
    vColor = aColor;
    vAlpha = aAlpha;
    vRot = aRot;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.25), 1.0, 38.0);
  }
`;

const ADDITIVE_FRAGMENT = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;
  void main(){
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float core = 1.0 - smoothstep(0.0, 1.0, d);
    float glow = core * core * (3.0 - 2.0 * core);
    gl_FragColor = vec4(vColor, glow * vAlpha);
  }
`;

const PETAL_FRAGMENT = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;
  void main(){
    vec2 p = gl_PointCoord - 0.5;
    float s = sin(vRot);
    float c = cos(vRot);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    p.x *= 1.7;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float a = (1.0 - smoothstep(0.45, 1.0, d)) * vAlpha;
    gl_FragColor = vec4(pow(vColor, vec3(2.2)), a);
  }
`;

export class IslandParticles {
  constructor({ scene, renderer = null, quality = 'low', mode = 'on', seed = 20260101 } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.enabled = mode !== 'off';
    this.quality = quality === 'high' ? 'high' : 'low';
    this.profile = particleProfile(this.quality);
    this.capacity = particleProfile('high');
    this.rng = makeRng(seed + 977);
    this.time = 0;

    const high = this.capacity;
    this.fireflies = scatterFireflies(high.fireflies, makeRng(seed + 1));
    this.petals = scatterPetals(high.petals, makeRng(seed + 2));
    this.motes = scatterMotes(high.motes, makeRng(seed + 3));
    this.bursts = [];

    this.additiveMaterial = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: POINT_VERTEX,
      fragmentShader: ADDITIVE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.petalMaterial = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: POINT_VERTEX,
      fragmentShader: PETAL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });

    this.fireflyLayer = this.makeLayer('particles-fireflies', high.fireflies, this.additiveMaterial, 4);
    this.moteLayer = this.makeLayer('particles-motes', high.motes, this.additiveMaterial, 3);
    this.burstLayer = this.makeLayer('particles-bursts', high.burstMax, this.additiveMaterial, 6);
    this.petalLayer = this.makeLayer('particles-petals', high.petals, this.petalMaterial, 2);

    this.applyDrawRanges();
  }

  makeLayer(name, capacity, material, renderOrder) {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(capacity * 3);
    const colors = new Float32Array(capacity * 3);
    const alphas = new Float32Array(capacity);
    const sizes = new Float32Array(capacity);
    const rots = new Float32Array(capacity);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aRot', new THREE.BufferAttribute(rots, 1));
    geometry.setDrawRange(0, 0);
    const points = new THREE.Points(geometry, material);
    points.name = name;
    points.frustumCulled = false;
    points.renderOrder = renderOrder;
    points.visible = this.enabled;
    points.userData.particles = true;
    this.scene?.add(points);
    return { geometry, positions, colors, alphas, sizes, rots, points };
  }

  applyDrawRanges() {
    const p = this.profile;
    const on = this.enabled;
    for (const layer of [this.fireflyLayer, this.moteLayer, this.petalLayer, this.burstLayer]) {
      if (layer?.points) layer.points.visible = on;
    }
    if (!this.fireflyLayer) return;
    this.fireflyLayer.geometry.setDrawRange(0, on ? p.fireflies : 0);
    this.moteLayer.geometry.setDrawRange(0, on ? p.motes : 0);
    this.petalLayer.geometry.setDrawRange(0, on ? p.petals : 0);
    if (!on) this.burstLayer.geometry.setDrawRange(0, 0);
  }

  setQuality(quality) {
    const next = quality === 'high' ? 'high' : 'low';
    if (next === this.quality) return;
    this.quality = next;
    this.profile = particleProfile(next);
    this.applyDrawRanges();
  }

  /** Spawn a short reaction burst at a world position (actor's head). */
  burst(kind = 'heart', { x = 0, y = 2, z = 0 } = {}, { role = 'send' } = {}) {
    if (!this.enabled) return 0;
    const spec = BURST_KINDS[kind] ?? BURST_KINDS.sparkle;
    const factor = role === 'send' ? 1 : role === 'reply' ? 0.6 : 0.45;
    const wanted = Math.max(4, Math.round(spec.count * factor));
    const room = Math.max(0, this.capacity.burstMax - this.bursts.length);
    const count = Math.min(wanted, room);
    for (let i = 0; i < count; i += 1) {
      const dir = burstVelocity(kind, i, count);
      const jitter = this.rng();
      this.bursts.push({
        kind, age: 0,
        life: spec.life * (0.8 + jitter * 0.35),
        x: x + (jitter - 0.5) * 0.3,
        y: y + (this.rng() - 0.5) * 0.2,
        z: z + (this.rng() - 0.5) * 0.3,
        vx: dir[0] * spec.speed,
        vy: dir[1] * spec.speed + 0.4,
        vz: dir[2] * spec.speed,
        gravity: spec.gravity,
        size: 0.13 + this.rng() * 0.09,
        color: spec.color,
      });
    }
    return count;
  }

  update(dt, elapsed, night = 0.58, reducedMotion = false, quality = this.quality) {
    this.setQuality(quality);
    const scale = this.renderer ? Math.max(200, (this.renderer.domElement?.height ?? 640) * 1.2) : 768;
    this.additiveMaterial.uniforms.uScale.value = scale;
    this.petalMaterial.uniforms.uScale.value = scale;
    if (!this.enabled) {
      this.applyDrawRanges();
      return;
    }
    const profile = this.profile;
    const intensity = profile.intensity;
    const step = reducedMotion ? dt * 0.35 : dt;
    const t = (this.time += reducedMotion ? dt * 0.35 : dt);
    const nightClamped = Math.min(1, Math.max(0, Number.isFinite(night) ? night : 0.58));

    // --- Fireflies -----------------------------------------------------------
    {
      const layer = this.fireflyLayer;
      const { positions, colors, alphas, sizes, rots } = layer;
      const count = profile.fireflies;
      for (let i = 0; i < count; i += 1) {
        const f = this.fireflies[i];
        const slot = i * 3;
        const ox = Math.sin(t * f.speed + f.phase) * f.orbit;
        const oz = Math.cos(t * f.speed * 0.83 + f.phase * 1.7) * f.orbit;
        positions[slot] = f.x + ox;
        positions[slot + 1] = f.y + Math.sin(t * f.speed * 1.6 + f.phase) * 0.35;
        positions[slot + 2] = f.z + oz;
        colors[slot] = f.color[0];
        colors[slot + 1] = f.color[1];
        colors[slot + 2] = f.color[2];
        const blink = 0.5 + 0.5 * Math.sin(t * f.blinkSpeed + f.blinkPhase);
        alphas[i] = fireflyAlpha(nightClamped, blink) * intensity;
        sizes[i] = f.size * (0.85 + blink * 0.25);
        rots[i] = 0;
      }
      this.flush(layer);
      layer.geometry.setDrawRange(0, count);
    }

    // --- Dust motes ----------------------------------------------------------
    {
      const layer = this.moteLayer;
      const { positions, colors, alphas, sizes, rots } = layer;
      const count = profile.motes;
      for (let i = 0; i < count; i += 1) {
        const m = this.motes[i];
        const slot = i * 3;
        positions[slot] = m.x + Math.sin(t * m.speed + m.phase) * m.orbit;
        positions[slot + 1] = m.y + Math.cos(t * m.speed * 0.7 + m.phase * 1.3) * 0.6;
        positions[slot + 2] = m.z + Math.cos(t * m.speed * 0.9 + m.phase) * m.orbit;
        colors[slot] = m.color[0];
        colors[slot + 1] = m.color[1];
        colors[slot + 2] = m.color[2];
        const twinkle = 0.5 + 0.5 * Math.sin(t * m.twinkleSpeed + m.twinklePhase);
        alphas[i] = (0.3 + 0.7 * twinkle) * (1 - nightClamped * 0.35) * 0.7 * intensity;
        sizes[i] = m.size * (0.85 + twinkle * 0.35);
        rots[i] = 0;
      }
      this.flush(layer);
      layer.geometry.setDrawRange(0, count);
    }

    // --- Petals --------------------------------------------------------------
    {
      const layer = this.petalLayer;
      const { positions, colors, alphas, sizes, rots } = layer;
      const count = profile.petals;
      const trees = PARTICLE_TREES;
      for (let i = 0; i < count; i += 1) {
        const petal = this.petals[i];
        petal.y -= petal.fall * step;
        const sway = Math.sin(t * petal.swaySpeed + petal.phase);
        petal.x += (petal.driftX + sway * petal.sway) * step;
        petal.z += (petal.driftZ + Math.cos(t * petal.swaySpeed * 0.8 + petal.phase) * petal.sway * 0.8) * step;
        petal.rot += petal.rotSpeed * step;
        // Respawn above a canopy (or over the plaza) once a petal reaches the ground.
        if (petal.y < 0.08) {
          const r = this.rng();
          if (petal.town) {
            petal.x = -28 + r * 56;
            petal.z = 4 + this.rng() * 46;
            petal.y = 8.5 + this.rng() * 3.5;
          } else {
            const tree = trees[Math.floor(r * trees.length)];
            petal.x = tree[0] + (this.rng() - 0.5) * 3.4;
            petal.z = tree[1] + (this.rng() - 0.5) * 3.4;
            petal.y = 5.6 + this.rng() * 1.6;
          }
        }
        const slot = i * 3;
        positions[slot] = petal.x;
        positions[slot + 1] = petal.y;
        positions[slot + 2] = petal.z;
        colors[slot] = petal.color[0];
        colors[slot + 1] = petal.color[1];
        colors[slot + 2] = petal.color[2];
        const fade = Math.min(1, Math.max(0, (petal.y - 0.05) / 0.55));
        alphas[i] = fade * (0.86 - nightClamped * 0.22) * intensity;
        sizes[i] = petal.size;
        rots[i] = petal.rot;
      }
      this.flush(layer);
      layer.geometry.setDrawRange(0, count);
    }

    // --- Reaction bursts -----------------------------------------------------
    {
      const layer = this.burstLayer;
      const { positions, colors, alphas, sizes, rots } = layer;
      let alive = 0;
      const drag = Math.pow(0.7, step);
      for (let i = 0; i < this.bursts.length; i += 1) {
        const b = this.bursts[i];
        b.age += step;
        if (b.age >= b.life) continue;
        // Buoyant or falling depending on the reaction; still drifts up like sparks.
        b.vy += (-b.gravity * 0.9) * step;
        b.vx *= drag; b.vy *= drag; b.vz *= drag;
        b.x += b.vx * step; b.y += b.vy * step; b.z += b.vz * step;
        const lifeT = 1 - b.age / b.life;
        const slot = alive * 3;
        positions[slot] = b.x;
        positions[slot + 1] = b.y;
        positions[slot + 2] = b.z;
        colors[slot] = b.color[0];
        colors[slot + 1] = b.color[1];
        colors[slot + 2] = b.color[2];
        alphas[alive] = Math.pow(lifeT, 1.25) * 0.85;
        sizes[alive] = b.size * (0.75 + lifeT * 0.5);
        rots[alive] = 0;
        this.bursts[alive] = b;
        alive += 1;
      }
      this.bursts.length = alive;
      this.flush(layer);
      layer.geometry.setDrawRange(0, alive);
    }
  }

  flush(layer) {
    const g = layer.geometry;
    for (const name of ['position', 'aColor', 'aAlpha', 'aSize', 'aRot']) {
      g.attributes[name].needsUpdate = true;
    }
  }

  diagnostics() {
    const on = this.enabled;
    return {
      mode: on ? 'ambient+bursts' : 'off',
      quality: this.quality,
      layers: on ? 4 : 0,
      draws: on ? 4 : 0,
      fireflies: on ? this.profile.fireflies : 0,
      petals: on ? this.profile.petals : 0,
      motes: on ? this.profile.motes : 0,
      bursts: this.bursts.length,
      burstMax: this.profile.burstMax,
      capacity: {
        fireflies: this.capacity.fireflies,
        petals: this.capacity.petals,
        motes: this.capacity.motes,
        bursts: this.capacity.burstMax,
      },
    };
  }

  dispose() {
    for (const layer of [this.fireflyLayer, this.moteLayer, this.petalLayer, this.burstLayer]) {
      layer?.points?.removeFromParent();
      layer?.geometry?.dispose();
    }
    this.additiveMaterial.dispose();
    this.petalMaterial.dispose();
  }
}
