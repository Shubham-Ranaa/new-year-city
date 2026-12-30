import * as THREE from 'three';

/**
 * Atmosphere: screen-space sun shafts (god rays), volumetric lamp halos and
 * drifting ground mist around the shoreline.
 *
 * - God rays sample the HDR scene along lines toward the projected sun disk,
 *   masking the bright sky halo (and excluding super-bright emissive lamps with
 *   an upper luminance bound) so warm shafts radiate from the sunset through
 *   trees, towers and roofs. Strength fades with `night` and when the sun
 *   leaves the view.
 * - Lamp halos are additive soft sprites at the 18 street-lamp heads and the 2
 *   dock lamps, pulsing gently and growing stronger toward midnight.
 * - Ground mist is large, very soft translucent sprites drifting low over the
 *   shoreline ring; warm at sunset, cooler blue at night.
 *
 * `?atmosphere=off` hides every layer and disables god rays for same-build A/B.
 */

export const ATMOSPHERE_MODES = Object.freeze(['full', 'off']);

export const ATMOSPHERE_PROFILES = Object.freeze({
  low: Object.freeze({
    godRays: Object.freeze({ samples: 12, density: 0.78, decay: 0.9, threshold: 0.55, bandTop: 2.3, weight: 0.34 }),
    halos: Object.freeze({ intensity: 0.34, size: 2.8 }),
    mist: Object.freeze({ count: 26, opacity: 0.13, sizeMin: 12, sizeMax: 24 }),
  }),
  high: Object.freeze({
    godRays: Object.freeze({ samples: 24, density: 0.86, decay: 0.92, threshold: 0.55, bandTop: 2.3, weight: 0.46 }),
    halos: Object.freeze({ intensity: 0.44, size: 3.1 }),
    mist: Object.freeze({ count: 44, opacity: 0.16, sizeMin: 13, sizeMax: 28 }),
  }),
});

export function atmosphereProfile(quality = 'low') {
  return { ...ATMOSPHERE_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

/** `?atmosphere=off` hides rays/halos/mist (same-build A/B comparisons). */
export function requestedAtmosphereMode(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    return new URLSearchParams(search).get('atmosphere') === 'off' ? 'off' : 'full';
  } catch {
    return 'full';
  }
}

/** Street-lamp heads (18 around radius 38.5) and the two dock lamps (island.js). */
export const LAMP_HEADS = Object.freeze([
  ...Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2;
    return Object.freeze([Math.cos(a) * 38.5 + 0.54, 3.93, Math.sin(a) * 38.5]);
  }),
  Object.freeze([-1.8, 3.43, 96]),
  Object.freeze([3.2, 3.43, 96]),
]);

const _sunNdc = new THREE.Vector3();
const _sunView = new THREE.Vector3();

/**
 * Project the sun disk to screen UV and report how strongly god rays should
 * read: 1 when the sun is comfortably in frame, fading to 0 once it is more
 * than `margin` outside, and 0 when behind the camera.
 */
export function sunScreenState(camera, sunWorld, margin = 0.45) {
  if (!camera || !sunWorld) return { u: 0.5, v: 0.5, visible: 0, inFront: false };
  camera.updateMatrixWorld();
  _sunView.copy(sunWorld).applyMatrix4(camera.matrixWorldInverse);
  const inFront = _sunView.z < 0;
  _sunNdc.copy(sunWorld).project(camera);
  const u = _sunNdc.x * 0.5 + 0.5;
  const v = _sunNdc.y * 0.5 + 0.5;
  if (!inFront || !Number.isFinite(u) || !Number.isFinite(v)) return { u: 0.5, v: 0.5, visible: 0, inFront };
  const maxAxis = Math.max(Math.abs(_sunNdc.x), Math.abs(_sunNdc.y));
  // 1 inside the viewport; fades linearly to 0 at (1 + margin).
  const overshoot = Math.max(0, maxAxis - 1);
  const visible = Math.max(0, 1 - overshoot / Math.max(0.0001, margin));
  return { u: Math.min(1.2, Math.max(-0.2, u)), v: Math.min(1.2, Math.max(-0.2, v)), visible, inFront };
}

export function makeAtmosphereRng(seed = 4242) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Deterministic shoreline mist sprites: low, large, spread around the island ring. */
export function scatterMist(count, rng = makeAtmosphereRng(31)) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const radius = 92 + rng() * 38;
    list.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      y: 0.8 + rng() * 2.8,
      phase: rng() * Math.PI * 2,
      alpha: 0.55 + rng() * 0.45,
      size: 0.75 + rng() * 0.5,
    });
  }
  return list;
}

/** God-rays full-screen shader (linear HDR in, linear HDR out — OutputPass tone maps). */
export const GOD_RAYS_SHADER = Object.freeze({
  name: 'IslandGodRaysShader',
  defines: Object.freeze({ SAMPLES: 12 }),
  uniforms: {
    tDiffuse: { value: null },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0 },
    uDensity: { value: 0.82 },
    uDecay: { value: 0.935 },
    uThreshold: { value: 0.42 },
    uBandTop: { value: 2.6 },
    uWeight: { value: 1.0 },
    uColor: { value: new THREE.Color(1.0, 0.6, 0.32) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreen;
    uniform float uStrength;
    uniform float uDensity;
    uniform float uDecay;
    uniform float uThreshold;
    uniform float uBandTop;
    uniform float uWeight;
    uniform vec3 uColor;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) { gl_FragColor = base; return; }
      vec2 delta = (uSunScreen - vUv) * (uDensity / float(SAMPLES));
      vec2 uv = vUv;
      float acc = 0.0;
      float wsum = 0.0;
      float weight = 1.0;
      for (int i = 0; i < SAMPLES; i++) {
        uv += delta;
        vec2 clamped = clamp(uv, vec2(0.001), vec2(0.999));
        vec3 s = texture2D(tDiffuse, clamped).rgb;
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        // Bright sky halo contributes; super-bright emissive lamps are excluded
        // so lamp heads do not paint shafts of their own.
        float mask = smoothstep(uThreshold, uThreshold + 0.3, lum) * (1.0 - smoothstep(uBandTop - 1.1, uBandTop, lum));
        acc += mask * weight;
        wsum += weight;
        weight *= uDecay;
      }
      acc /= max(wsum, 0.0001);
      vec2 d = (uSunScreen - vUv) * vec2(1.0, 0.72);
      float dist = length(d);
      float falloff = 1.0 - smoothstep(0.38, 1.4, dist);
      float rays = acc * uStrength * (0.3 + 0.7 * falloff);
      gl_FragColor = vec4(base.rgb + uColor * rays * uWeight, base.a);
    }
  `,
});

const HALO_VERTEX = `
  attribute float aSize;
  attribute float aPhase;
  uniform float uScale;
  uniform float uNight;
  uniform float uIntensity;
  uniform float uTime;
  varying float vGlow;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    float flicker = 0.86 + 0.14 * sin(uTime * 1.6 + aPhase);
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.5), 1.0, 240.0);
    vGlow = flicker * (0.25 + 0.75 * uNight) * uIntensity;
  }
`;

const HALO_FRAGMENT = `
  varying float vGlow;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float falloff = pow(1.0 - d, 2.6);
    vec3 warm = vec3(1.0, 0.6, 0.28);
    gl_FragColor = vec4(warm * 1.2, falloff * 0.26 * vGlow);
  }
`;

const MIST_VERTEX = `
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uTime;
  varying float vA;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.055 + aPhase) * 3.4;
    p.z += cos(uTime * 0.047 + aPhase * 1.3) * 2.6;
    p.y += sin(uTime * 0.09 + aPhase * 0.7) * 0.35;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.5), 1.0, 460.0);
    vA = aAlpha;
  }
`;

const MIST_FRAGMENT = `
  uniform vec3 uTint;
  uniform float uOpacity;
  varying float vA;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float falloff = pow(max(0.0, 1.0 - d), 2.2);
    gl_FragColor = vec4(uTint, falloff * vA * uOpacity);
  }
`;

/**
 * Create the atmosphere layers (lamp halos + shoreline mist) and their
 * uniforms. God rays live in postfx (ShaderPass) and read `godRayStrength`
 * / `enabled` from this controller each frame.
 */
export function createAtmosphere({ scene, camera = null, quality = 'low', mode = 'full', seed = 20260101 } = {}) {
  const profileKey = quality === 'high' ? 'high' : 'low';
  let currentQuality = profileKey;
  let enabled = mode !== 'off';

  const haloMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 700 },
      uNight: { value: 0.58 },
      uIntensity: { value: ATMOSPHERE_PROFILES[profileKey].halos.intensity },
      uTime: { value: 0 },
    },
    vertexShader: HALO_VERTEX,
    fragmentShader: HALO_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const mistMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 700 },
      uTime: { value: 0 },
      uTint: { value: new THREE.Color('#ffd2b8') },
      uOpacity: { value: ATMOSPHERE_PROFILES[profileKey].mist.opacity },
    },
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  const mistHigh = ATMOSPHERE_PROFILES.high.mist;
  const mistSeed = scatterMist(mistHigh.count, makeAtmosphereRng(seed + 31));

  const haloGeometry = new THREE.BufferGeometry();
  haloGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LAMP_HEADS.flat()), 3));
  haloGeometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(LAMP_HEADS.map((_, i) => ATMOSPHERE_PROFILES[profileKey].halos.size * (0.85 + ((i * 37) % 31) / 100))), 1));
  haloGeometry.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(LAMP_HEADS.map((_, i) => i * 1.7)), 1));
  const halos = new THREE.Points(haloGeometry, haloMaterial);
  halos.name = 'atmosphere-halos';
  halos.frustumCulled = false;
  halos.renderOrder = 4;
  halos.visible = enabled;
  scene?.add(halos);

  const mistGeometry = new THREE.BufferGeometry();
  mistGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mistSeed.flatMap((m) => [m.x, m.y, m.z])), 3));
  mistGeometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(mistSeed.map((m) => mistHigh.sizeMin + m.size * (mistHigh.sizeMax - mistHigh.sizeMin))), 1));
  mistGeometry.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(mistSeed.map((m) => m.phase)), 1));
  mistGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(mistSeed.map((m) => m.alpha)), 1));
  const mist = new THREE.Points(mistGeometry, mistMaterial);
  mist.name = 'atmosphere-mist';
  mist.frustumCulled = false;
  mist.renderOrder = 1;
  mist.visible = enabled;
  scene?.add(mist);

  const mistWarm = new THREE.Color('#ffd2b8');
  const mistCool = new THREE.Color('#7e97c2');

  let time = 0;
  let night = 0.58;

  function mistRange() {
    const p = ATMOSPHERE_PROFILES[currentQuality].mist;
    return Math.min(mistHigh.count, Math.max(0, p.count));
  }
  function applyDrawRanges() {
    halos.visible = enabled;
    mist.visible = enabled;
    haloGeometry.setDrawRange(0, enabled ? LAMP_HEADS.length : 0);
    mistGeometry.setDrawRange(0, enabled ? mistRange() : 0);
  }
  applyDrawRanges();

  function setQuality(qualityName) {
    const next = qualityName === 'high' ? 'high' : 'low';
    currentQuality = next;
    haloMaterial.uniforms.uIntensity.value = ATMOSPHERE_PROFILES[next].halos.intensity;
    mistMaterial.uniforms.uOpacity.value = ATMOSPHERE_PROFILES[next].mist.opacity;
    applyDrawRanges();
  }

  function setEnabled(value) {
    enabled = Boolean(value);
    applyDrawRanges();
  }

  function update(dt, elapsed, nextNight = 0.58, reducedMotion = false) {
    time = reducedMotion ? 0.35 : elapsed;
    night = Math.min(1, Math.max(0, Number.isFinite(nextNight) ? nextNight : 0.58));
    haloMaterial.uniforms.uTime.value = time;
    haloMaterial.uniforms.uNight.value = night;
    mistMaterial.uniforms.uTime.value = reducedMotion ? 0.6 : time;
    mistMaterial.uniforms.uTint.value.copy(mistWarm).lerp(mistCool, Math.min(1, Math.max(0, (night - 0.45) / 0.5)));
    if (camera?.isPerspectiveCamera) {
      const height = (typeof innerHeight === 'number' && innerHeight > 0) ? innerHeight : 640;
      const scale = height * 1.15;
      haloMaterial.uniforms.uScale.value = scale;
      mistMaterial.uniforms.uScale.value = scale;
    }
  }

  /** God-ray intensity factor driven by day/night, enabled flag and sun visibility (0..1). */
  function godRaysStrength(sunVisible) {
    if (!enabled) return 0;
    const day = 1 - night;
    return Math.max(0, Math.min(1, sunVisible)) * (0.25 + 0.75 * day);
  }

  function diagnostics() {
    const p = ATMOSPHERE_PROFILES[currentQuality];
    return {
      mode: enabled ? 'full' : 'off',
      enabled,
      quality: currentQuality,
      night: +night.toFixed(3),
      godRays: {
        enabled,
        samples: p.godRays.samples,
        density: p.godRays.density,
        decay: p.godRays.decay,
        threshold: p.godRays.threshold,
        weight: p.godRays.weight,
      },
      halos: { count: enabled ? LAMP_HEADS.length : 0, intensity: p.halos.intensity },
      mist: { count: enabled ? mistRange() : 0, opacity: p.mist.opacity },
    };
  }

  function dispose() {
    halos.removeFromParent();
    mist.removeFromParent();
    haloGeometry.dispose();
    mistGeometry.dispose();
    haloMaterial.dispose();
    mistMaterial.dispose();
  }

  return {
    halos, mist, haloMaterial, mistMaterial,
    get enabled() { return enabled; },
    get night() { return night; },
    setQuality, setEnabled, update, godRaysStrength, diagnostics, dispose,
    applyDrawRanges,
  };
}
