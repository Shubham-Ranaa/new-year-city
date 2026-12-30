import * as THREE from 'three';

/**
 * Living ocean for the island:
 *  - Gerstner (trochoidal) waves in the vertex shader with analytic normals,
 *  - a real planar reflection pass (mirrored camera + oblique near clip into an
 *    HDR target) sampled projectively with wave distortion and Fresnel,
 *  - a procedural tileable flow map (RG current direction + B foam seed) driving
 *    two-phase advected foam streaks along the shore,
 *  - crest + shoreline foam and a warm sun glint.
 *
 * `?water=legacy` (or a device where planar reflections cannot be created)
 * falls back to the previous low-cost ripple shader.
 */

export const WATER_LEVEL = -0.6;

/** Gerstner wave trains (world metres). Steepness sum stays below 1 so crests never loop. */
export const WATER_WAVES = Object.freeze([
  Object.freeze([0.8, 0.6, 0.20, 190]),
  Object.freeze([-0.6, 0.8, 0.12, 120]),
  Object.freeze([0.96, -0.28, 0.07, 78]),
  Object.freeze([-0.28, -0.96, 0.035, 52]),
]);

export const WATER_PROFILES = Object.freeze({
  low: Object.freeze({
    waves: 3,
    reflectionScale: 0.5,
    reflectionMaxWidth: 1024,
    reflectionSamples: 0,
    flow: true,
    waveSpeed: 1,
    foam: 0.85,
    reflectivity: 0.94,
    angularSegments: 96,
    radialRings: 64,
    segments: 96,
  }),
  high: Object.freeze({
    waves: 4,
    reflectionScale: 0.75,
    reflectionMaxWidth: 1600,
    reflectionSamples: 0,
    flow: true,
    waveSpeed: 1.08,
    foam: 1,
    reflectivity: 0.97,
    angularSegments: 144,
    radialRings: 84,
    segments: 144,
  }),
});

export const WATER_MODES = Object.freeze(['gerstner-planar-flow', 'legacy']);

export function waterProfile(quality = 'low') {
  return { ...WATER_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

/** Deep-water dispersion: omega = sqrt(g*k) * speedFactor. */
export function gerstnerPhase(dirX, dirZ, amplitude, wavelength, x, z, time, speed = 1) {
  const k = (Math.PI * 2) / wavelength;
  const omega = Math.sqrt(9.81 * k) * speed;
  return {
    phase: k * (dirX * x + dirZ * z) - omega * time,
    k,
    omega,
    amplitude,
    horizontalFactor: k * amplitude,
  };
}

/** CPU mirror of the vertex shader's Gerstner displacement (used by tests/tools). */
export function sampleGerstner(x, z, time, waveCount = WATER_WAVES.length, speed = 1) {
  let dx = 0, dy = 0, dz = 0;
  let nx = 0, ny = 1, nz = 0;
  const count = Math.max(0, Math.min(WATER_WAVES.length, waveCount));
  for (let i = 0; i < count; i += 1) {
    const [dirX, dirZ, amplitude, wavelength] = WATER_WAVES[i];
    const w = gerstnerPhase(dirX, dirZ, amplitude, wavelength, x, z, time, speed);
    const s = Math.sin(w.phase);
    const c = Math.cos(w.phase);
    dx += dirX * amplitude * c;
    dz += dirZ * amplitude * c;
    dy += amplitude * s;
    nx -= dirX * w.horizontalFactor * c;
    nz -= dirZ * w.horizontalFactor * c;
    ny -= w.horizontalFactor * s;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: x + dx, y: dy, z: z + dz, normal: [nx / len, ny / len, nz / len] };
}

export function waveMaxAmplitude(waveCount = WATER_WAVES.length) {
  return WATER_WAVES.slice(0, Math.max(0, Math.min(WATER_WAVES.length, waveCount)))
    .reduce((sum, wave) => sum + wave[2], 0);
}

export function totalWaveSteepness(waveCount = WATER_WAVES.length) {
  return WATER_WAVES.slice(0, Math.max(0, Math.min(WATER_WAVES.length, waveCount)))
    .reduce((sum, wave) => sum + (Math.PI * 2 * wave[2]) / wave[3], 0);
}

/**
 * Polar ocean disc: dense rings near the island (where the camera looks at
 * the water) and progressively coarser rings toward the horizon. This keeps
 * Gerstner wavelengths well sampled without a million-vertex uniform grid.
 */
export function buildOceanGeometry({ angularSegments = 96, radialRings = 64, radius = 1600, power = 2.2 } = {}) {
  const columns = Math.max(3, Math.floor(angularSegments) + 1);
  const rows = Math.max(2, Math.floor(radialRings) + 1);
  const positions = new Float32Array(rows * columns * 3);
  const indices = [];
  let offset = 0;
  for (let ring = 0; ring < rows; ring += 1) {
    const t = ring / (rows - 1);
    const r = radius * Math.pow(t, power);
    for (let column = 0; column < columns; column += 1) {
      const angle = (column / (columns - 1)) * Math.PI * 2;
      positions[offset++] = Math.cos(angle) * r;
      positions[offset++] = Math.sin(angle) * r;
      positions[offset++] = 0;
    }
  }
  for (let ring = 0; ring < rows - 1; ring += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const a = ring * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), radius + 1);
  return geometry;
}

/** Reflection target dimensions per quality/device pixel ratio. */
export function reflectionSize(profile, width, height, pixelRatio = 1) {
  const effectiveWidth = Math.max(1, width * pixelRatio);
  const effectiveHeight = Math.max(1, height * pixelRatio);
  const scale = profile.reflectionScale;
  let w = Math.max(1, Math.round(effectiveWidth * scale));
  let h = Math.max(1, Math.round(effectiveHeight * scale));
  const maxWidth = profile.reflectionMaxWidth;
  if (w > maxWidth) {
    const ratio = maxWidth / w;
    w = maxWidth;
    h = Math.max(1, Math.round(h * ratio));
  }
  return [w, h];
}

/** Deterministic flow-map data generation (direction field + foam mask). */
const FLOW_SIZE = 128;

function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(x, y, cells, seed) {
  const fx = x * cells, fy = y * cells;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const x0 = ((ix % cells) + cells) % cells, x1 = (x0 + 1) % cells;
  const y0 = ((iy % cells) + cells) % cells, y1 = (y0 + 1) % cells;
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

/**
 * Pure flow-map sample at (u, v) in [0,1). R,G = encoded current direction
 * (0..1), B = foam seed. Tiles seamlessly.
 */
export function sampleFlowMap(u, v) {
  const uu = ((u % 1) + 1) % 1;
  const vv = ((v % 1) + 1) % 1;
  const swirl = periodicNoise(uu, vv, 5, 301) * 0.65 + periodicNoise(uu, vv, 11, 307) * 0.35;
  const angle = swirl * Math.PI * 2 + Math.sin(vv * Math.PI * 2) * 0.75;
  // Stream mostly along +u with the swirl bending it into eddies (never zero).
  const dx = 0.55 + Math.cos(angle) * 0.45;
  const dz = Math.sin(angle) * 0.9;
  const len = Math.hypot(dx, dz) || 1;
  const foam = periodicNoise(uu, vv, 9, 313) * 0.6 + periodicNoise(uu, vv, 21, 317) * 0.4;
  return [dx / len * 0.5 + 0.5, dz / len * 0.5 + 0.5, foam];
}

function createFlowMapTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = FLOW_SIZE;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(FLOW_SIZE, FLOW_SIZE);
  for (let y = 0; y < FLOW_SIZE; y += 1) {
    for (let x = 0; x < FLOW_SIZE; x += 1) {
      const [r, g, b] = sampleFlowMap((x + 0.5) / FLOW_SIZE, (y + 0.5) / FLOW_SIZE);
      const i = (y * FLOW_SIZE + x) * 4;
      image.data[i] = Math.round(r * 255);
      image.data[i + 1] = Math.round(g * 255);
      image.data[i + 2] = Math.round(b * 255);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'water-flow-map';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const LEGACY_VERTEX = `
  uniform float uTime;
  varying vec2 vWorld;
  varying vec3 vWorldPos;
  varying float vRipple;
  varying float vDepth;
  void main(){
    vec3 p=position;
    float wave=sin(p.x*0.068+uTime*0.62)*0.12+cos(p.y*0.087-uTime*0.51)*0.10+sin((p.x+p.y)*0.12+uTime)*0.035;
    p.z=wave;
    vec4 world=modelMatrix*vec4(p,1.0);
    vec4 mv=viewMatrix*world;
    vWorld=world.xz; vWorldPos=world.xyz; vRipple=wave; vDepth=-mv.z;
    gl_Position=projectionMatrix*mv;
  }
`;

const LEGACY_FRAGMENT = `
  uniform float uTime;
  uniform float uNight;
  uniform vec3 uFog;
  uniform vec3 uSunDir;
  varying vec2 vWorld;
  varying vec3 vWorldPos;
  varying float vRipple;
  varying float vDepth;
  void main(){
    float broken=sin(vWorld.x*0.055+uTime*0.13)*sin(vWorld.y*0.17)*0.5+0.5;
    float sunsetBand=exp(-pow((vWorld.x+64.0)/21.0,2.0));
    float lightTrail=pow(max(0.0,sin(vWorld.y*1.4+vRipple*25.0)),15.0)*sunsetBand;
    vec3 deep=mix(vec3(0.055,0.19,0.26),vec3(0.023,0.071,0.15),uNight);
    vec3 nearColor=mix(vec3(0.15,0.31,0.35),vec3(0.065,0.14,0.23),uNight);
    vec3 color=mix(deep,nearColor,clamp(vRipple*1.8+0.36,0.0,1.0));
    color+=vec3(0.74,0.35,0.18)*lightTrail*(0.19+broken*0.14)*(1.0-uNight*0.55);
    vec2 delta=vWorld-vec2(0.0,0.0);
    float angle=atan(delta.y,delta.x);
    float shore=length(delta)+sin(angle*9.0)*1.4+sin(angle*5.0)*2.0-106.0;
    float foam=(1.0-smoothstep(0.0,1.45,abs(shore)))*0.11;
    color+=vec3(0.61,0.72,0.73)*foam;
    vec3 waterN=normalize(vec3(
      sin(vWorld.x*0.5+uTime*0.9)*0.05+sin(vWorld.x*0.12+uTime*0.5)*0.09,
      1.0,
      cos(vWorld.y*0.42-uTime*0.8)*0.05));
    vec3 viewDir=normalize(cameraPosition-vWorldPos);
    vec3 reflDir=reflect(-viewDir,waterN);
    vec3 zenithSky=mix(vec3(0.095,0.225,0.385),vec3(0.012,0.032,0.086),uNight);
    vec3 horizonSky=mix(vec3(0.82,0.39,0.26),vec3(0.15,0.23,0.37),uNight);
    vec3 skyRef=mix(horizonSky,zenithSky,smoothstep(0.0,0.55,reflDir.y));
    float sunAlign=max(dot(reflDir,uSunDir),0.0);
    skyRef+=vec3(1.0,0.62,0.34)*(pow(sunAlign,32.0)*1.5+pow(sunAlign,4.0)*0.16)*(1.0-uNight*0.55);
    float fresnel=0.035+0.84*pow(1.0-clamp(dot(viewDir,waterN),0.0,1.0),4.5);
    color=mix(color,skyRef,clamp(fresnel,0.0,0.82));
    float fog=1.0-exp(-vDepth*0.0012);
    color=mix(color,uFog,clamp(fog,0.0,0.97));
    gl_FragColor=vec4(pow(clamp(color,0.0,1.0),vec3(2.2)),0.96);
  }
`;

const WAVE_VERTEX = `
  uniform float uTime;
  uniform float uWaveSpeed;
  uniform vec4 uWaves[WAVE_COUNT];
  uniform mat4 uTextureMatrix;
  varying vec2 vWorld;
  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vWaveHeight;
  varying float vDepth;
  varying vec4 vReflUv;
  void main(){
    // Plane is rotated so local (x, y) -> world (x, z) and local z -> world y.
    vec2 q = vec2(position.x, -position.y);
    vec3 disp = vec3(0.0);
    vec3 n = vec3(0.0, 1.0, 0.0);
    float heightSum = 0.0;
    for (int i = 0; i < WAVE_COUNT; i++) {
      vec2 dir = uWaves[i].xy;
      float amp = uWaves[i].z;
      float wavelength = uWaves[i].w;
      float k = 6.28318530718 / wavelength;
      float omega = sqrt(9.81 * k) * uWaveSpeed;
      float phase = k * dot(dir, q) - omega * uTime;
      float s = sin(phase);
      float c = cos(phase);
      // Trochoidal displacement: crests tighten horizontally (choppy, not sine).
      disp.x += dir.x * amp * c;
      disp.z += dir.y * amp * c;
      disp.y += amp * s;
      float ka = k * amp;
      n.x -= dir.x * ka * c;
      n.z -= dir.y * ka * c;
      n.y -= ka * s;
      heightSum += amp * s;
    }
    vec3 p = vec3(position.x + disp.x, position.y - disp.z, disp.y);
    vec4 world = modelMatrix * vec4(p, 1.0);
    vec4 mv = viewMatrix * world;
    vWorld = vec2(world.x, world.z);
    vWorldPos = world.xyz;
    vWaveNormal = normalize(n);
    vWaveHeight = heightSum;
    vDepth = -mv.z;
    vReflUv = uTextureMatrix * vec4(world.xyz, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const WAVE_FRAGMENT = `
  uniform float uTime;
  uniform float uNight;
  uniform float uFoam;
  uniform float uReflectivity;
  uniform float uHasReflection;
  uniform vec3 uFog;
  uniform vec3 uSunDir;
  uniform sampler2D uReflection;
  uniform sampler2D uFlowMap;
  uniform float uMaxAmplitude;
  varying vec2 vWorld;
  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vWaveHeight;
  varying float vDepth;
  varying vec4 vReflUv;

  void main(){
    vec2 delta = vWorld;
    float radius = length(delta);
    float angle = atan(delta.y, delta.x);
    float shore = radius + sin(angle * 9.0) * 1.4 + sin(angle * 5.0) * 2.0 - 106.0;

    // --- Animated flow map: RG current direction, B foam seed (two-phase advection).
    vec2 fuv = vWorld * 0.012;
    vec3 flowSample = texture2D(uFlowMap, fuv).rgb;
    vec2 flowDir = flowSample.xy * 2.0 - 1.0;
    float t0 = fract(uTime * 0.21);
    float t1 = fract(uTime * 0.21 + 0.5);
    float blendPhase = abs(1.0 - 2.0 * t0);
    vec2 adv0 = fuv - flowDir * t0 * 0.075;
    vec2 adv1 = fuv - flowDir * t1 * 0.075;
    float flowFoam0 = texture2D(uFlowMap, adv0).b;
    float flowFoam1 = texture2D(uFlowMap, adv1).b;
    float flowFoam = mix(flowFoam0, flowFoam1, blendPhase);

    // --- Normal: Gerstner analytic normal + flow-advected small ripples.
    float rippleA = texture2D(uFlowMap, vWorld * 0.045 + flowDir * uTime * 0.02).b - 0.5;
    float rippleB = texture2D(uFlowMap, vWorld * 0.085 - flowDir * uTime * 0.03).b - 0.5;
    vec3 N = normalize(vWaveNormal + vec3(rippleA * 0.08 + flowDir.x * 0.03, 0.0, rippleB * 0.08 + flowDir.y * 0.03));

    // --- Water body colour (display-referred palette kept from the original sea).
    vec3 deep = mix(vec3(0.055, 0.19, 0.26), vec3(0.023, 0.071, 0.15), uNight);
    vec3 nearColor = mix(vec3(0.15, 0.31, 0.35), vec3(0.065, 0.14, 0.23), uNight);
    float crest = clamp(vWaveHeight / max(uMaxAmplitude, 0.001) * 0.5 + 0.5, 0.0, 1.0);
    vec3 color = mix(deep, nearColor, clamp(crest * 0.28 + length(N.xz) * 1.3, 0.0, 1.0));

    // --- Reflection: planar HDR reflection texture, or analytic sky fallback.
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 reflDir = reflect(-viewDir, N);
    float fresnel = 0.035 + 0.86 * pow(1.0 - clamp(dot(viewDir, N), 0.0, 1.0), 4.6);

    vec3 skyRef;
    if (uHasReflection > 0.5) {
      vec2 ruv = vReflUv.xy / max(vReflUv.w, 0.0001);
      ruv += N.xz * 0.022 + vec2(rippleA, rippleB) * 0.004;
      ruv = clamp(ruv, vec2(0.004), vec2(0.996));
      // Soft 4-tap blur: keeps the mirrored sunset/town readable without the
      // hard banding that single-tap wave-distorted sampling produces.
      vec2 px = vec2(0.0042, 0.0042);
      vec3 linearRefl = texture2D(uReflection, ruv + px).rgb
                      + texture2D(uReflection, ruv - px).rgb
                      + texture2D(uReflection, ruv + vec2(px.x, -px.y)).rgb
                      + texture2D(uReflection, ruv + vec2(-px.x, px.y)).rgb;
      linearRefl *= 0.25;
      // Reflection target holds linear HDR; convert to the display-referred palette.
      skyRef = pow(max(linearRefl, 0.0), vec3(0.454545));
    } else {
      vec3 zenithSky = mix(vec3(0.095, 0.225, 0.385), vec3(0.012, 0.032, 0.086), uNight);
      vec3 horizonSky = mix(vec3(0.82, 0.39, 0.26), vec3(0.15, 0.23, 0.37), uNight);
      skyRef = mix(horizonSky, zenithSky, smoothstep(0.0, 0.55, reflDir.y));
    }
    // Blend the warm analytic sunset sky over the mirror: keeps sea colour
    // luminous and gradient-smooth even when facing away from the sun disk.
    vec3 zenithTint = mix(vec3(0.095, 0.225, 0.385), vec3(0.012, 0.032, 0.086), uNight);
    vec3 horizonTint = mix(vec3(0.82, 0.39, 0.26), vec3(0.15, 0.23, 0.37), uNight);
    skyRef = mix(skyRef, mix(horizonTint, zenithTint, smoothstep(0.0, 0.55, reflDir.y)), 0.38);

    color = mix(color, skyRef, clamp(fresnel * uReflectivity, 0.0, 0.94));

    // --- Warm sun glint on wave facets (extra punch at sunset).
    float sunAlign = max(dot(reflDir, uSunDir), 0.0);
    float day = 1.0 - uNight * 0.55;
    color += vec3(1.0, 0.66, 0.36) * (pow(sunAlign, 180.0) * 2.4 + pow(sunAlign, 22.0) * 0.35) * day * (0.5 + 0.5 * clamp(vWaveHeight * 2.5 + 0.6, 0.0, 1.0));

    // --- Foam: animated shoreline band + subtle wave-crest caps streamed by the flow map.
    float shoreBand = 1.0 - smoothstep(0.0, 3.4, abs(shore));
    float shoreCore = 1.0 - smoothstep(0.0, 1.25, abs(shore));
    float streak = smoothstep(0.35, 0.82, flowFoam);
    float shoreFoam = shoreBand * (0.35 + 0.65 * streak) * 0.55 + shoreCore * (0.3 + 0.4 * flowFoam) * 0.62;
    float crestFoam = smoothstep(0.74, 1.0, crest + rippleA * 0.12) * smoothstep(0.35, 0.85, flowFoam) * 0.26;
    float foam = clamp((shoreFoam + crestFoam) * uFoam, 0.0, 0.92);
    vec3 foamColor = mix(vec3(0.74, 0.82, 0.83), vec3(0.42, 0.52, 0.62), uNight * 0.65);
    color = mix(color, foamColor, foam);

    float fog = 1.0 - exp(-vDepth * 0.0012);
    color = mix(color, uFog, clamp(fog, 0.0, 0.97));
    // Match the display-referred palette after OutputPass tone mapping.
    gl_FragColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(2.2)), 0.96);
  }
`;

const BIAS_MATRIX = new THREE.Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, 0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0,
);

/**
 * Create the ocean mesh + planar reflection controller.
 * @returns {object} water controller with mesh, uniforms, update/render helpers, setQuality, setSize, dispose, diagnostics.
 */
export function createWater({ renderer, scene, camera, quality = 'low', mode = 'auto', width = innerWidth, height = innerHeight }) {
  const profile = waterProfile(quality);
  const requestedLegacy = mode === 'legacy';
  const wantsReflection = !requestedLegacy;

  const uniforms = {
    uTime: { value: 0 },
    uNight: { value: 0.44 },
    uFog: { value: new THREE.Color('#66727e') },
    uSunDir: { value: new THREE.Vector3(-0.597, 0.098, -0.796).normalize() },
    uWaveSpeed: { value: profile.waveSpeed },
    uWaves: { value: WATER_WAVES.map((wave) => new THREE.Vector4(...wave)) },
    uTextureMatrix: { value: new THREE.Matrix4() },
    uReflection: { value: null },
    uHasReflection: { value: 0 },
    uFlowMap: { value: null },
    uFoam: { value: profile.foam },
    uReflectivity: { value: profile.reflectivity },
    uMaxAmplitude: { value: waveMaxAmplitude(profile.waves) },
  };

  let material;
  if (requestedLegacy) {
    material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: uniforms.uTime, uNight: uniforms.uNight, uFog: uniforms.uFog, uSunDir: uniforms.uSunDir,
      },
      vertexShader: LEGACY_VERTEX, fragmentShader: LEGACY_FRAGMENT, transparent: false,
    });
  } else {
    material = new THREE.ShaderMaterial({
      uniforms,
      defines: { WAVE_COUNT: profile.waves },
      vertexShader: WAVE_VERTEX, fragmentShader: WAVE_FRAGMENT, transparent: false,
      side: THREE.DoubleSide,
    });
  }

  const geometry = requestedLegacy
    ? new THREE.PlaneGeometry(1600, 1600, profile.segments, profile.segments)
    : buildOceanGeometry(profile);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ocean';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = WATER_LEVEL;
  mesh.frustumCulled = false;
  mesh.userData.water = true;
  scene.add(mesh);

  // --- Planar reflection setup -------------------------------------------------
  const virtualCamera = new THREE.PerspectiveCamera();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);
  const planePosition = new THREE.Vector3(0, WATER_LEVEL, 0);
  const camPos = new THREE.Vector3();
  const view = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const target = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const clipPlane = new THREE.Vector4();
  const qVec = new THREE.Vector4();
  let reflectionTarget = null;
  let hasReflection = false;
  let reflectionDirty = true;
  let reflectionStats = { calls: 0, triangles: 0 };

  function setupReflectionTarget() {
    const dpr = renderer.getPixelRatio();
    const [rw, rh] = reflectionSize(profile, width, height, dpr);
    if (reflectionTarget) {
      if (reflectionTarget.width !== rw || reflectionTarget.height !== rh) reflectionTarget.setSize(rw, rh);
      return;
    }
    try {
      reflectionTarget = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        samples: profile.reflectionSamples,
        depthBuffer: true,
      });
      reflectionTarget.texture.name = 'IslandWater.reflection';
      uniforms.uReflection.value = reflectionTarget.texture;
      hasReflection = true;
    } catch {
      reflectionTarget = null;
      hasReflection = false;
    }
  }

  if (wantsReflection) {
    setupReflectionTarget();
    let flowMap = null;
    try {
      flowMap = createFlowMapTexture();
    } catch {
      flowMap = null;
    }
    uniforms.uFlowMap.value = flowMap;
    uniforms.uHasReflection.value = hasReflection ? 1 : 0;
    if (!flowMap) {
      // Flow sampler needs a texture; fall back to legacy if it cannot be created.
      uniforms.uHasReflection.value = 0;
    }
  }

  function updateReflection() {
    if (!hasReflection || !reflectionTarget || !wantsReflection) return;
    // Reflect the main camera across the horizontal water plane (Reflector math).
    camPos.setFromMatrixPosition(camera.matrixWorld);
    view.copy(planePosition).sub(camPos).reflect(normal).negate().add(planePosition);
    rotation.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rotation).add(camPos);
    target.copy(planePosition).sub(lookAt).reflect(normal).negate().add(planePosition);
    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.near = camera.near;
    virtualCamera.far = camera.far;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    const textureMatrix = uniforms.uTextureMatrix.value;
    textureMatrix.copy(BIAS_MATRIX);
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);

    // Oblique near clip so nothing below the water plane leaks into the mirror.
    plane.setFromNormalAndCoplanarPoint(normal, planePosition).applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const projection = virtualCamera.projectionMatrix;
    qVec.x = (Math.sign(clipPlane.x) + projection.elements[8]) / projection.elements[0];
    qVec.y = (Math.sign(clipPlane.y) + projection.elements[9]) / projection.elements[5];
    qVec.z = -1.0;
    qVec.w = (1.0 + projection.elements[10]) / projection.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(qVec));
    projection.elements[2] = clipPlane.x;
    projection.elements[6] = clipPlane.y;
    projection.elements[10] = clipPlane.z + 1.0 - 0.003;
    projection.elements[14] = clipPlane.w;
    virtualCamera.projectionMatrixInverse.copy(projection).invert();

    // Render the mirrored scene (water hidden). Shadow maps are left to the
    // renderer's normal shadow pass: suppressing them here once made materials
    // compile without shadow samplers before the beauty pass created the shadow
    // map, which then produced sampler/shadow-texture mismatches and failed draws.
    const previousAutoClear = renderer.autoClear;
    const previousTarget = renderer.getRenderTarget();
    const previousXr = renderer.xr.enabled;
    if (renderer.xr) renderer.xr.enabled = false;
    mesh.visible = false;
    renderer.setRenderTarget(reflectionTarget);
    renderer.autoClear = true;
    renderer.clear();
    renderer.render(scene, virtualCamera);
    reflectionStats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    mesh.visible = true;
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    if (renderer.xr) renderer.xr.enabled = previousXr;
    reflectionDirty = false;
  }

  function setQuality(qualityName) {
    const nextQuality = qualityName === 'high' ? 'high' : 'low';
    profileKey = nextQuality;
    const next = waterProfile(nextQuality);
    const legacy = requestedLegacy;
    if (!legacy) {
      const count = next.waves;
      material.defines.WAVE_COUNT = count;
      material.needsUpdate = true;
      uniforms.uMaxAmplitude.value = waveMaxAmplitude(count);
      uniforms.uFoam.value = next.foam;
      uniforms.uReflectivity.value = next.reflectivity;
      uniforms.uWaveSpeed.value = next.waveSpeed;
    }
    if (reflectionTarget) {
      const [rw, rh] = reflectionSize(next, width, height, renderer.getPixelRatio());
      reflectionTarget.setSize(rw, rh);
    }
    refreshGeometry();
  }

  let profileKey = quality === 'high' ? 'high' : 'low';
  let currentSegments = -1;
  function refreshGeometry() {
    if (requestedLegacy) return;
    const profileNow = WATER_PROFILES[profileKey];
    if (profileNow.angularSegments === currentSegments) return;
    currentSegments = profileNow.angularSegments;
    const nextGeometry = buildOceanGeometry(profileNow);
    mesh.geometry.dispose();
    mesh.geometry = nextGeometry;
  }

  function setSize(nextWidth, nextHeight) {
    width = Math.max(1, Math.round(nextWidth));
    height = Math.max(1, Math.round(nextHeight));
    const profileNow = WATER_PROFILES[profileKey];
    if (reflectionTarget) {
      const [rw, rh] = reflectionSize(profileNow, width, height, renderer.getPixelRatio());
      reflectionTarget.setSize(rw, rh);
    }
  }

  function setDpr() {
    // Pixel ratio changes are followed by setSize from scene.resize().
  }

  function diagnostics() {
    return {
      mode: requestedLegacy || !hasReflection ? 'legacy' : 'gerstner-planar-flow',
      // Legacy mode was explicitly requested vs automatic fallback.
      legacyRequested: requestedLegacy,
      gerstnerWaves: requestedLegacy ? 0 : WATER_PROFILES[profileKey].waves,
      planarReflection: Boolean(hasReflection && !requestedLegacy),
      reflectionSize: reflectionTarget ? [reflectionTarget.width, reflectionTarget.height] : null,
      reflectionScale: WATER_PROFILES[profileKey].reflectionScale,
      flowMap: Boolean(uniforms.uFlowMap.value),
      waveAmplitude: waveMaxAmplitude(WATER_PROFILES[profileKey].waves),
      foam: WATER_PROFILES[profileKey].foam,
      segments: WATER_PROFILES[profileKey].segments,
      quality: profileKey,
      reflectionDraws: reflectionStats.calls,
    };
  }

  function dispose() {
    mesh.geometry.dispose();
    material.dispose();
    reflectionTarget?.dispose();
    uniforms.uFlowMap.value?.dispose();
    mesh.removeFromParent();
  }

  return {
    mesh, material, uniforms, virtualCamera,
    updateReflection, setQuality, setSize, dispose, diagnostics,
    refreshGeometry,
    get reflectionTarget() { return reflectionTarget; },
    get reflectionStats() { return reflectionStats; },
  };
}
