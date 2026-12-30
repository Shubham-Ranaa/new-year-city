import * as THREE from 'three';

/**
 * Procedural HDRI sunset sky + image-based lighting (IBL).
 *
 * A single analytic sky shader drives both:
 *  - the visible sky dome (clouds, sun halo, horizon glow), and
 *  - a PMREM environment map rendered from that same sky, assigned to
 *    `scene.environment` so every PBR material picks up sky/ground reflections
 *    and ambient irradiance without shipping a large external HDR file.
 */

/** Direction toward the visible sunset sun disk at (-165, 27, -220). */
export const SUN_DIRECTION = Object.freeze([-0.597, 0.098, -0.796]);
export const SKY_SUN_DIRECTION = new THREE.Vector3(...SUN_DIRECTION).normalize();

/** Environment-map resolution used for PMREM generation (one-off at init). */
export const ENVIRONMENT_SIZE = Object.freeze({ low: 96, high: 128 });

/** Ambient levels for rendering the baked environment probe (sunset dusk). */
export const ENVIRONMENT_NIGHT = 0.44;

/**
 * Image-based-lighting strength across sunset → midnight. Never zero: the
 * environment map keeps providing sky tint + reflections at midnight, softer.
 */
export function environmentIntensity(night = ENVIRONMENT_NIGHT) {
  const n = Math.min(1, Math.max(0, Number.isFinite(night) ? night : ENVIRONMENT_NIGHT));
  return 0.54 + (1 - n) * 0.58;
}

export function environmentSize(quality = 'low') {
  return quality === 'high' ? ENVIRONMENT_SIZE.high : ENVIRONMENT_SIZE.low;
}

const skyVertex = `
  varying vec3 vSkyDir;
  void main(){
    vSkyDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const skyFragment = `
  uniform float uNight;
  uniform vec3 uSunDir;
  varying vec3 vSkyDir;

  float hash21(vec2 p){
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float skyFbm(vec2 p){
    float v = 0.0, a = 0.5;
    for(int i = 0; i < 4; i++){
      v += a * vnoise(p);
      p = p * 2.03 + vec2(11.3, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main(){
    vec3 d = normalize(vSkyDir);
    float h = d.y;
    float day = 1.0 - uNight;

    // Base gradient: sunset glow near the horizon, deep zenith above.
    vec3 sunset = mix(vec3(0.80, 0.37, 0.25), vec3(0.15, 0.23, 0.37), uNight);
    vec3 zenith = mix(vec3(0.095, 0.225, 0.385), vec3(0.012, 0.032, 0.086), uNight);
    float t = smoothstep(-0.04, 0.60, h);
    vec3 color = mix(sunset, zenith, t);

    float sun = clamp(dot(d, uSunDir), 0.0, 1.0);

    // Warm horizon band concentrated around the sunset direction.
    float horizon = exp(-abs(h) * 9.0);
    color += vec3(1.0, 0.50, 0.22) * horizon * (0.08 + 0.36 * pow(sun, 2.0)) * (0.35 + 0.65 * day);

    // Sun halo: broad warm bloom + tight bright core.
    color += vec3(1.0, 0.62, 0.30) * (pow(sun, 8.0) * 0.50 + pow(sun, 80.0) * 1.35) * (0.35 + 0.65 * day);

    // Sunset cloud layer on a dome projection: fades at the horizon and overhead.
    vec2 cuv = d.xz / (max(h, 0.0) + 0.34);
    float clouds = skyFbm(cuv * 0.95 + vec2(3.1, 8.4));
    float cloudMask = smoothstep(0.48, 0.76, clouds) * smoothstep(0.015, 0.16, h) * (1.0 - 0.35 * smoothstep(0.55, 0.95, h));
    float lit = pow(sun, 3.0);
    vec3 cloudColor = mix(vec3(0.36, 0.28, 0.36), vec3(1.06, 0.60, 0.38), clamp(lit * 1.15 + 0.28 * day, 0.0, 1.0));
    cloudColor = mix(cloudColor, vec3(0.045, 0.055, 0.085), uNight * 0.72);
    color = mix(color, cloudColor, cloudMask * 0.74);

    // Lower hemisphere: ground bounce colour (grass/town mix) for believable IBL.
    vec3 groundColor = mix(vec3(0.16, 0.175, 0.115), vec3(0.045, 0.052, 0.068), uNight);
    color = mix(color, groundColor, smoothstep(0.0, -0.08, h));

    #ifdef ENV_MAP
      // Bake a hot sun core so metal highlights and reflections pick up the sunset.
      color += vec3(1.0, 0.72, 0.42) * pow(sun, 180.0) * (10.0 + 12.0 * day);
    #else
      color = clamp(color, 0.0, 1.0);
    #endif

    // Author in display-referred terms, then linearise for the HDR pipeline.
    gl_FragColor = vec4(pow(max(color, 0.0), vec3(2.2)), 1.0);
  }
`;

/** Shared sky material for the visible dome (flat) or the PMREM probe (ENV_MAP). */
export function createSkyMaterial({ night = ENVIRONMENT_NIGHT, envMap = false } = {}) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uNight: { value: night },
      uSunDir: { value: SKY_SUN_DIRECTION.clone() },
    },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: !envMap,
    fog: false,
  });
  if (envMap) material.defines = { ENV_MAP: '' };
  return material;
}

/**
 * Bake the procedural sunset sky (with clouds, sun halo and ground bounce) into
 * a PMREM environment render target. Returns null if prefiltering is unavailable
 * so the game can fall back to hemisphere-only lighting.
 */
export function createSkyEnvironment(renderer, { size = ENVIRONMENT_SIZE.low } = {}) {
  if (!renderer?.capabilities?.isWebGL2) return null;
  let material;
  let geometry;
  let generator;
  try {
    const envScene = new THREE.Scene();
    material = createSkyMaterial({ night: ENVIRONMENT_NIGHT, envMap: true });
    geometry = new THREE.SphereGeometry(10, 48, 24);
    envScene.add(new THREE.Mesh(geometry, material));
    generator = new THREE.PMREMGenerator(renderer);
    const target = generator.fromScene(envScene, 0.03, 0.1, 100, { size });
    return { target, texture: target.texture, size };
  } catch (error) {
    console.warn('Procedural environment map unavailable; using hemisphere lighting only.', error);
    return null;
  } finally {
    generator?.dispose();
    geometry?.dispose();
    material?.dispose();
  }
}
