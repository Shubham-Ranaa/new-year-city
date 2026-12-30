import * as THREE from 'three';

/**
 * Procedural PBR-ready material maps (albedo + roughness + height).
 *
 * Every map set is generated once on a small canvas from deterministic seeded
 * noise, then shared by every material that uses that pattern. Repeated/instanced
 * geometry samples the textures with triplanar projection in anchor-local space,
 * so texel density is consistent across differently sized meshes, there is no
 * UV stretching on the shared unit geometries, and moving rides keep their
 * texture attached to the vehicle rather than swimming through world space.
 */

export const TEXTURE_SIZE = 256;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const fract = (value) => value - Math.floor(value);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Periodic value noise: wraps exactly at integer UV boundaries. */
function noise2(x, y, cellsX, cellsY, seed = 0) {
  const fx = x * cellsX;
  const fy = y * cellsY;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smooth(fx - ix);
  const ty = smooth(fy - iy);
  const x0 = ((ix % cellsX) + cellsX) % cellsX;
  const x1 = (x0 + 1) % cellsX;
  const y0 = ((iy % cellsY) + cellsY) % cellsY;
  const y1 = (y0 + 1) % cellsY;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

function fbm(x, y, cells, seed, octaves = 4) {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  let frequency = cells;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += noise2(x, y, frequency, frequency, seed + octave * 131) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum / total;
}

function tileCoords(u, v, cols, rows, stagger = false) {
  const row = Math.floor(v * rows);
  const shift = stagger && (row & 1) ? 0.5 : 0;
  const colF = u * cols + shift;
  const col = Math.floor(colF);
  const wrappedCol = ((col % cols) + cols) % cols;
  return {
    tile: hash2(wrappedCol, row % rows, 911),
    lx: colF - col,
    ly: v * rows - row,
    row,
    wrappedCol,
  };
}

/**
 * Pure samplers: (u, v) in [0, 1) -> [shade (sRGB grayscale, around 0.8-1.0),
 * roughness multiplier, height 0..1]. All functions tile seamlessly.
 */
const PATTERN_BUILDERS = {
  plaster: {
    scale: 0.36,
    bump: 2.6,
    displace: 0.012,
    sample(u, v) {
      const mottle = fbm(u, v, 4, 31, 4);
      const grain = noise2(u, v, 40, 40, 57);
      const streak = noise2(u, v, 14, 3, 71);
      const shade = clamp01(0.88 + (mottle - 0.5) * 0.11 + (grain - 0.5) * 0.05 - Math.max(0, 0.55 - streak) * 0.08);
      const rough = clamp01(0.85 + (mottle - 0.5) * 0.09 + (grain - 0.5) * 0.05);
      const height = clamp01(0.35 + mottle * 0.3 + grain * 0.35);
      return [shade, rough, height];
    },
  },
  roof: {
    scale: 0.5,
    bump: 3.6,
    displace: 0.028,
    sample(u, v) {
      const { tile, lx, ly } = tileCoords(u, v, 8, 9, true);
      const lip = ly > 0.93 ? (ly - 0.93) / 0.07 : 0;
      // Both row edges are shadowed grooves, so the tile row wraps cleanly at v = 1 -> 0.
      const seam = lx < 0.05 || lx > 0.95 || ly < 0.06 || ly > 0.95;
      const shade = seam
        ? 0.46 + tile * 0.05
        : clamp01(0.8 + (tile - 0.5) * 0.16 + ly * 0.07 - lip * 0.1 + (noise2(u, v, 64, 64, 29) - 0.5) * 0.03);
      const height = seam ? 0.18 : clamp01(0.35 + Math.sin(Math.PI * ly) * 0.45 + (tile - 0.5) * 0.08);
      const rough = seam ? 0.94 : clamp01(0.83 + (tile - 0.5) * 0.07);
      return [shade, rough, height];
    },
  },
  wood: {
    scale: 0.42,
    bump: 2.9,
    displace: 0.016,
    sample(u, v) {
      const row = Math.floor(v * 6);
      const rowWrapped = ((row % 6) + 6) % 6;
      const ly = v * 6 - row;
      const plank = hash2(rowWrapped, 17, 441);
      const vv = fract(fract(v) + Math.sin(u * Math.PI * 2) * 0.008);
      const grain = noise2(u, vv, 3, 22, 53) * 0.62 + noise2(u, vv, 5, 46, 61) * 0.38;
      const butt = Math.abs(fract(u + plank) - 0.5) < 0.014;
      const seam = ly < 0.045 || ly > 0.955 || butt;
      const shade = seam ? 0.44 : clamp01(0.86 + (plank - 0.5) * 0.1 + (grain - 0.5) * 0.16);
      const rough = seam ? 0.95 : clamp01(0.8 + (grain - 0.5) * 0.09);
      const height = seam ? 0.15 : clamp01(0.55 + (grain - 0.5) * 0.35);
      return [shade, rough, height];
    },
  },
  stone: {
    scale: 0.32,
    bump: 3.1,
    displace: 0.04,
    sample(u, v) {
      const { tile, lx, ly } = tileCoords(u, v, 3, 5, true);
      const mortar = lx < 0.03 || lx > 0.97 || ly < 0.05 || ly > 0.95;
      const speck = noise2(u, v, 28, 28, 83);
      const shade = mortar ? 0.5 : clamp01(0.86 + (tile - 0.5) * 0.12 + (speck - 0.5) * 0.06);
      const rough = mortar ? 0.94 : clamp01(0.86 + (tile - 0.5) * 0.05);
      const height = mortar ? 0.2 : clamp01(0.6 + (tile - 0.5) * 0.1 + (speck - 0.5) * 0.2);
      return [shade, rough, height];
    },
  },
  cobble: {
    scale: 0.5,
    bump: 4,
    displace: 0.05,
    sample(u, v) {
      const { tile, lx, ly } = tileCoords(u, v, 7, 7, true);
      const dx = lx - 0.5;
      const dy = ly - 0.5;
      const wobble = 0.06 * (noise2(u, v, 16, 16, 97) - 0.5);
      const r = Math.sqrt(dx * dx + dy * dy) + wobble;
      const stone = r < 0.43;
      const dome = clamp01(1 - r / 0.43);
      const shade = stone
        ? clamp01(0.8 + (tile - 0.5) * 0.16 + (dome - 0.5) * 0.08)
        : clamp01(0.42 + noise2(u, v, 32, 32, 101) * 0.08);
      const rough = stone ? clamp01(0.84 + (1 - dome) * 0.1) : 0.97;
      const height = stone ? clamp01(0.25 + dome * 0.7) : 0.12;
      return [shade, rough, height];
    },
  },
  grass: {
    scale: 0.2,
    bump: 3.6,
    displace: 0.045,
    sample(u, v) {
      const patch = fbm(u, v, 4, 113, 4);
      const clump = noise2(u, v, 13, 13, 131);
      const blades = noise2(u, v, 46, 46, 127);
      const fine = noise2(u, v, 96, 96, 139);
      // Large sunlit/dry patches mixed with lush deep-green clumps, plus visible blade streaks.
      const dry = smooth(clamp01((patch - 0.36) / 0.3));
      const bladeLight = blades * 0.5 + fine * 0.24 + clump * 0.26;
      const light = clamp01(0.5 + bladeLight * 0.78);
      const r = clamp01(light * (0.72 + dry * 0.4));
      const g = clamp01(light * (0.9 + dry * 0.03));
      const b = clamp01(light * (0.64 - dry * 0.14));
      const rough = clamp01(0.94 - dry * 0.05);
      const height = clamp01(0.14 + clump * 0.28 + bladeLight * 0.56);
      return [r, g, b, rough, height];
    },
  },
  sand: {
    scale: 0.33,
    bump: 1.7,
    displace: 0.02,
    sample(u, v) {
      const fine = noise2(u, v, 72, 72, 151);
      const ripple = Math.sin((fract(v) * 6 + noise2(u, v, 4, 4, 157) * 0.9) * Math.PI * 2) * 0.5 + 0.5;
      const shade = clamp01(0.9 + (fine - 0.5) * 0.1 + (ripple - 0.5) * 0.05);
      const rough = clamp01(0.89 + (fine - 0.5) * 0.05);
      const height = clamp01(0.35 + ripple * 0.3 + fine * 0.25);
      return [shade, rough, height];
    },
  },
  metal: {
    scale: 0.6,
    bump: 1.3,
    displace: 0.006,
    sample(u, v) {
      const streak = noise2(u, v, 3, 46, 173) * 0.65 + noise2(u, v, 7, 80, 179) * 0.35;
      const shade = clamp01(0.9 + (streak - 0.5) * 0.07);
      const rough = clamp01(0.72 + (streak - 0.5) * 0.16);
      const height = clamp01(0.5 + (streak - 0.5) * 0.35);
      return [shade, rough, height];
    },
  },
  foliage: {
    scale: 0.62,
    bump: 4.4,
    displace: 0.022,
    sample(u, v) {
      const clump = noise2(u, v, 7, 7, 191) * 0.55 + noise2(u, v, 5, 5, 193) * 0.45;
      const leaves = noise2(u, v, 17, 17, 197) * 0.6 + noise2(u, v, 31, 31, 199) * 0.4;
      const fine = noise2(u, v, 60, 60, 211);
      // Clear leaf clusters: dark gaps between rounded, sunlit leaf masses so the
      // canopy reads as foliage even on small 1.8 m tree crowns lit at dusk.
      const cluster = noise2(u, v, 12, 12, 223) * 0.7 + noise2(u, v, 24, 24, 227) * 0.3;
      const gap = Math.pow(clamp01(1 - cluster * 1.1), 1.6);
      const leaf = clamp01(leaves * 0.65 + fine * 0.35);
      const shade = clamp01(0.24 + leaf * 0.76 - gap * 0.22);
      const tip = clamp01((cluster - 0.52) / 0.3);
      const r = clamp01(shade * (0.66 + tip * 0.5));
      const g = clamp01(shade * (0.86 + tip * 0.2));
      const b = clamp01(shade * (0.58 - tip * 0.08));
      const rough = clamp01(0.95 - tip * 0.12);
      const height = clamp01(0.1 + cluster * 0.42 + leaf * 0.38 + fine * 0.1);
      return [r, g, b, rough, height];
    },
  },
  paving: {
    scale: 0.18,
    bump: 2.7,
    displace: 0.018,
    sample(u, v) {
      const { tile, lx, ly } = tileCoords(u, v, 4, 4, true);
      const joint = lx < 0.025 || lx > 0.975 || ly < 0.035 || ly > 0.965;
      const mottle = fbm(u, v, 8, 211, 3);
      const shade = joint ? 0.52 : clamp01(0.87 + (tile - 0.5) * 0.08 + (mottle - 0.5) * 0.08);
      const rough = joint ? 0.95 : clamp01(0.86 + (mottle - 0.5) * 0.07);
      const height = joint ? 0.25 : clamp01(0.62 + (mottle - 0.5) * 0.2);
      return [shade, rough, height];
    },
  },
};

export const PROCEDURAL_PATTERNS = Object.freeze(Object.fromEntries(
  Object.entries(PATTERN_BUILDERS).map(([name, def]) => [name, Object.freeze({ name, scale: def.scale, bump: def.bump, displace: def.displace })]),
));

/** Sample a pattern at normalized texture coordinates. Exposed for tests/tools. */
export function sampleProceduralPattern(name, u, v) {
  const builder = PATTERN_BUILDERS[name];
  if (!builder) throw new Error(`Unknown procedural pattern: ${name}`);
  return builder.sample(fract(u), fract(v));
}

/** World metres per texture tile (1 / scale) for documentation and tests. */
export function patternWorldSize(name) {
  const def = PROCEDURAL_PATTERNS[name];
  if (!def) throw new Error(`Unknown procedural pattern: ${name}`);
  return 1 / def.scale;
}

const patternCache = new Map();

/**
 * Per-channel brightness compensation: a flat [r, g, b] multiplier triple.
 * Nesting it (e.g. [tint, tint, tint]) turns Vector3 components into NaN and
 * blackens every textured surface, so keep this shape covered by tests.
 */
export function computeTint(linearSums, sampleCount) {
  const count = Math.max(1, sampleCount);
  return [0, 1, 2].map((channel) => {
    const average = (linearSums?.[channel] ?? 0) / count;
    return Math.min(1.6, Math.max(1, 1 / Math.max(0.2, average)));
  });
}

function createMaps(name, builder, anisotropy) {
  const size = TEXTURE_SIZE;
  const makeCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  };
  const colorCanvas = makeCanvas();
  const roughCanvas = makeCanvas();
  const heightCanvas = makeCanvas();
  const colorCtx = colorCanvas.getContext('2d');
  const roughCtx = roughCanvas.getContext('2d');
  const heightCtx = heightCanvas.getContext('2d');
  const colorImage = colorCtx.createImageData(size, size);
  const roughImage = roughCtx.createImageData(size, size);
  const heightImage = heightCtx.createImageData(size, size);
  const linearSum = [0, 0, 0];
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const sample = builder.sample(u, v);
      // Patterns may return [shade, rough, height] or an RGB multiplier
      // [red, green, blue, rough, height] for built-in colour variation.
      const color = sample.length === 5 ? sample.slice(0, 3) : [sample[0], sample[0], sample[0]];
      const rough = sample.length === 5 ? sample[3] : sample[1];
      const height = sample.length === 5 ? sample[4] : sample[2];
      const index = (y * size + x) * 4;
      colorImage.data[index] = Math.round(clamp01(color[0]) * 255);
      colorImage.data[index + 1] = Math.round(clamp01(color[1]) * 255);
      colorImage.data[index + 2] = Math.round(clamp01(color[2]) * 255);
      colorImage.data[index + 3] = 255;
      const roughByte = Math.round(clamp01(rough) * 255);
      roughImage.data[index] = roughByte;
      roughImage.data[index + 1] = roughByte;
      roughImage.data[index + 2] = roughByte;
      roughImage.data[index + 3] = 255;
      const heightByte = Math.round(clamp01(height) * 255);
      heightImage.data[index] = heightByte;
      heightImage.data[index + 1] = heightByte;
      heightImage.data[index + 2] = heightByte;
      heightImage.data[index + 3] = 255;
      for (let channel = 0; channel < 3; channel += 1) linearSum[channel] += Math.pow(clamp01(color[channel]), 2.2);
    }
  }
  colorCtx.putImageData(colorImage, 0, 0);
  roughCtx.putImageData(roughImage, 0, 0);
  heightCtx.putImageData(heightImage, 0, 0);
  const makeTexture = (canvas, colorSpace) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.name = `procedural-${name}`;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = colorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    return texture;
  };
  // Compensate each channel's linear-light average so textured surfaces keep
  // the same overall brightness and hue as the previous flat-colour materials.
  const tint = computeTint(linearSum, size * size);
  return {
    name,
    scale: builder.scale,
    bump: builder.bump,
    displace: builder.displace ?? 0.02,
    color: makeTexture(colorCanvas, THREE.SRGBColorSpace),
    roughness: makeTexture(roughCanvas, THREE.NoColorSpace),
    height: makeTexture(heightCanvas, THREE.NoColorSpace),
    tint,
  };
}

/** Get (or lazily generate) the shared procedural material maps for a pattern. */
export function getProceduralPattern(name, anisotropy = 4) {
  if (!PATTERN_BUILDERS[name]) return null;
  if (typeof document === 'undefined') return null;
  const key = `${name}:${anisotropy}`;
  if (!patternCache.has(key)) patternCache.set(key, createMaps(name, PATTERN_BUILDERS[name], anisotropy));
  return patternCache.get(key);
}

const PARALLAX_STEPS = 6;
const displacementState = { enabled: true, scale: 1, userSet: false, uniforms: new Set() };

/** `?displacement=off` gives an A/B switch without rebuilding any material. */
export function requestedDisplacementMode(search = typeof location !== 'undefined' ? location.search : '') {
  return new URLSearchParams(search).get('displacement') === 'off' ? 'off' : 'full';
}

function displacementValue(base) {
  return displacementState.enabled ? base * displacementState.scale : 0;
}

/** Toggle parallax-occlusion displacement at runtime (same-run A/B verification). */
export function setDisplacement(enabled, scale = 1) {
  displacementState.enabled = Boolean(enabled);
  displacementState.scale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
  displacementState.userSet = true;
  for (const uniform of displacementState.uniforms) uniform.value = displacementValue(uniform.baseDisplacement ?? 0);
  return displacementDiagnostics();
}

/** One shared displacement uniform per material so runtime toggles need no recompile. */
export function displacementUniformFor(material, base) {
  let uniform = material.userData.triDisplaceUniform;
  if (!uniform) {
    uniform = { value: displacementValue(base), baseDisplacement: base };
    material.userData.triDisplaceUniform = uniform;
    displacementState.uniforms.add(uniform);
  }
  return uniform;
}

/** Displacement settings and the per-pattern depth in metres currently applied. */
export function displacementDiagnostics() {
  return {
    enabled: displacementState.enabled,
    scale: displacementState.scale,
    steps: PARALLAX_STEPS,
    compiledMaterials: displacementState.uniforms.size,
    patterns: Object.fromEntries(Object.entries(PATTERN_BUILDERS).map(([name, def]) => [name, +displacementValue(def.displace ?? 0).toFixed(4)])),
  };
}

export const TRIPLANAR_VERTEX_HEAD = `
varying vec3 vTriPos;
varying vec3 vTriNormal;
varying vec3 vTriView;
varying mat3 vTriBasis;
`;

export const TRIPLANAR_VERTEX_SAMPLE = `
vec3 triN = objectNormal;
// Camera position in the mesh's local space; both branches need a view vector
// expressed in the same axes as the triplanar sample coordinates.
vec3 triCamLocal = ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
#ifdef USE_INSTANCING
  // Instanced anchors already bake the metric scale into each instance matrix.
  vec4 triLocal = instanceMatrix * vec4( transformed, 1.0 );
  triN = mat3( instanceMatrix ) * triN;
  // Anchor-local coordinates -> view space for bump perturbation.
  mat3 triViewBasis = mat3( modelViewMatrix );
  vTriView = triCamLocal - triLocal.xyz;
#else
  // Non-instanced meshes (terrain cylinders, plaza, rings, hull) carry scale in
  // modelMatrix. Use its rotation/scale but drop translation so texel density
  // is in metres, scaled unit geometry fills several tiles, and textures on
  // moving parents (boat, balloon) stay attached to the object.
  vec4 triLocal = vec4( mat3( modelMatrix ) * transformed, 1.0 );
  // Coordinates/deltas are already in world axes, so convert to view with viewMatrix.
  mat3 triViewBasis = mat3( viewMatrix );
  vTriView = mat3( modelMatrix ) * ( triCamLocal - transformed );
#endif
vTriPos = triLocal.xyz;
// Rotate the object-space normal into world axes too: rotated planes (roads)
// must blend on their real face axis, not the unrotated geometry normal.
vTriNormal = normalize( mat3( modelMatrix ) * triN );
vTriBasis = triViewBasis;
`;

export const TRIPLANAR_FRAGMENT_HEAD = `
uniform sampler2D triColor;
uniform sampler2D triRough;
uniform sampler2D triHeight;
uniform float triScale;
uniform float triBump;
uniform float triDisplace;
uniform vec3 triTint;
varying vec3 vTriPos;
varying vec3 vTriNormal;
varying vec3 vTriView;
varying mat3 vTriBasis;
vec3 triWeights( vec3 n ) {
  vec3 w = pow( abs( n ), vec3( 4.0 ) );
  return w / max( 1e-5, w.x + w.y + w.z );
}
vec3 triSample( sampler2D tex, vec3 p, vec3 w, float s ) {
  vec3 cx = texture2D( tex, p.zy * s ).rgb;
  vec3 cy = texture2D( tex, p.xz * s ).rgb;
  vec3 cz = texture2D( tex, p.xy * s ).rgb;
  return cx * w.x + cy * w.y + cz * w.z;
}
// Parallax-occlusion displacement: march the height map along the view ray and
// return how far (in tile UV units) the visible surface point shifts, so cobbles,
// roof tiles, planks and stone blocks show real depth below the surface instead
// of only a bump-normal illusion. A constant ${PARALLAX_STEPS}-step loop with early exit keeps it
// mobile friendly; triDisplace is the marched depth in metres.
vec2 triParallax( vec2 uv, vec2 viewPlane, float viewDepth ) {
  float slope = min( 3.5, 1.0 / max( viewDepth, 0.08 ) );
  vec2 stepUv = viewPlane * slope * ( triDisplace * triScale / ${PARALLAX_STEPS.toFixed(1)} );
  float stepLen = length( stepUv );
  if ( stepLen > 0.085 ) stepUv *= 0.085 / stepLen;
  float layerStep = 1.0 / ${PARALLAX_STEPS.toFixed(1)};
  float layer = 0.0;
  vec2 cur = uv;
  float h = texture2D( triHeight, cur ).r;
  for ( int i = 0; i < ${PARALLAX_STEPS}; i++ ) {
    if ( layer >= h ) break;
    layer += layerStep;
    cur -= stepUv;
    h = texture2D( triHeight, cur ).r;
  }
  vec2 prev = cur + stepUv;
  float prevH = texture2D( triHeight, prev ).r;
  float afterDepth = h - layer;
  float beforeDepth = prevH - layer + layerStep;
  float denom = afterDepth - beforeDepth;
  float weight = abs( denom ) < 1e-4 ? 0.0 : clamp( afterDepth / denom, 0.0, 1.0 );
  return mix( cur, prev, weight ) - uv;
}
`;

export const TRIPLANAR_FRAGMENT_COLOR = `
vec3 triP = vTriPos;
vec3 triNw = normalize( vTriNormal );
vec3 triW = triWeights( triNw );
vec3 triViewDir = normalize( vTriView );
if ( triDisplace > 0.0 && dot( triViewDir, triViewDir ) > 0.01 ) {
  vec2 triShift;
  if ( triW.x >= triW.y && triW.x >= triW.z ) {
    triShift = triParallax( triP.zy * triScale, triViewDir.zy, triViewDir.x * sign( triNw.x ) );
    triP.zy += triShift / triScale;
  } else if ( triW.y >= triW.z ) {
    triShift = triParallax( triP.xz * triScale, triViewDir.xz, triViewDir.y * sign( triNw.y ) );
    triP.xz += triShift / triScale;
  } else {
    triShift = triParallax( triP.xy * triScale, triViewDir.xy, triViewDir.z * sign( triNw.z ) );
    triP.xy += triShift / triScale;
  }
}
diffuseColor.rgb *= triSample( triColor, triP, triW, triScale ) * triTint;
`;

export const TRIPLANAR_FRAGMENT_ROUGHNESS = `
roughnessFactor = clamp( roughnessFactor * triSample( triRough, triP, triW, triScale ).g, 0.05, 1.0 );
`;

export const TRIPLANAR_FRAGMENT_BUMP = `
{
  const float triStep = 1.5 / 256.0;
  vec2 triGrad = vec2( 0.0 );
  vec3 triDelta = vec3( 0.0 );
  if ( triW.x >= triW.y && triW.x >= triW.z ) {
    vec2 uv = triP.zy * triScale;
    float h0 = texture2D( triHeight, uv ).r;
    triGrad = vec2( texture2D( triHeight, uv + vec2( triStep, 0.0 ) ).r - h0,
                    texture2D( triHeight, uv + vec2( 0.0, triStep ) ).r - h0 );
    triDelta = vec3( 0.0, -triGrad.y, -triGrad.x ) * sign( triNw.x );
  } else if ( triW.y >= triW.z ) {
    vec2 uv = triP.xz * triScale;
    float h0 = texture2D( triHeight, uv ).r;
    triGrad = vec2( texture2D( triHeight, uv + vec2( triStep, 0.0 ) ).r - h0,
                    texture2D( triHeight, uv + vec2( 0.0, triStep ) ).r - h0 );
    triDelta = vec3( -triGrad.x, 0.0, -triGrad.y ) * sign( triNw.y );
  } else {
    vec2 uv = triP.xy * triScale;
    float h0 = texture2D( triHeight, uv ).r;
    triGrad = vec2( texture2D( triHeight, uv + vec2( triStep, 0.0 ) ).r - h0,
                    texture2D( triHeight, uv + vec2( 0.0, triStep ) ).r - h0 );
    triDelta = vec3( -triGrad.x, -triGrad.y, 0.0 ) * sign( triNw.z );
  }
  normal = normalize( normal + vTriBasis * ( triDelta * triBump ) );
}
`;

/**
 * Attach procedural albedo, roughness and bump-derived normal detail to a
 * MeshStandardMaterial. Works for both regular Meshes and InstancedMeshes.
 */
export function applyProceduralPattern(material, patternName, anisotropy = 4) {
  const pattern = getProceduralPattern(patternName, anisotropy);
  if (!pattern) return false;
  const tint = pattern.tint;
  if (!Array.isArray(tint) || tint.length !== 3 || tint.some((value) => !Number.isFinite(value))) {
    console.warn(`Procedural pattern ${patternName} has an invalid tint; keeping flat material.`);
    return false;
  }
  material.userData.proceduralPattern = patternName;
  if (!displacementState.userSet && requestedDisplacementMode() === 'off') displacementState.enabled = false;
  const displace = pattern.displace ?? 0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.triColor = { value: pattern.color };
    shader.uniforms.triRough = { value: pattern.roughness };
    shader.uniforms.triHeight = { value: pattern.height };
    shader.uniforms.triScale = { value: pattern.scale };
    shader.uniforms.triBump = { value: pattern.bump };
    shader.uniforms.triTint = { value: new THREE.Vector3(tint[0], tint[1], tint[2]) };
    // One shared uniform object per material so setDisplacement can toggle all
    // compiled surfaces at runtime without rebuilding programs.
    shader.uniforms.triDisplace = displacementUniformFor(material, displace);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TRIPLANAR_VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TRIPLANAR_VERTEX_SAMPLE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${TRIPLANAR_FRAGMENT_HEAD}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${TRIPLANAR_FRAGMENT_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${TRIPLANAR_FRAGMENT_ROUGHNESS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${TRIPLANAR_FRAGMENT_BUMP}`);
  };
  material.customProgramCacheKey = () => 'triplanar-procedural-v2-parallax';
  material.needsUpdate = true;
  return true;
}

/** Count generated pattern sets (for diagnostics/tests). */
export function cachedProceduralPatterns() {
  return patternCache.size;
}

/** Release generated textures. Call only when tearing down the whole game. */
export function disposeProceduralPatterns() {
  for (const pattern of patternCache.values()) {
    pattern.color.dispose();
    pattern.roughness.dispose();
    pattern.height.dispose();
  }
  patternCache.clear();
}
