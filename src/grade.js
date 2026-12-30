import * as THREE from 'three';

/**
 * Cinematic colour grade pass.
 *
 * Runs inside the linear HDR chain right before OutputPass (`render → ao →
 * bloom → godrays → grade → output`): saturation, a gentle contrast S-curve
 * around a mid-linear pivot, warm-highlight / cool-shadow split toning that
 * follows `night`, a subtle cool night cast and an aspect-aware vignette.
 * Values stay linear so OutputPass applies ACES tone mapping + sRGB once.
 *
 * `?grade=off` (or `engine.setGrade(false)`) disables the pass for same-build
 * A/B screenshots.
 */

export const GRADE_PROFILES = Object.freeze({
  low: Object.freeze({
    saturation: 1.16,
    contrast: 1.1,
    vignette: 0.34,
    warmth: 0.075,
  }),
  high: Object.freeze({
    saturation: 1.22,
    contrast: 1.14,
    vignette: 0.4,
    warmth: 0.09,
  }),
});

export const GRADE_MODES = Object.freeze(['on', 'off']);

export function gradeProfile(quality = 'low') {
  return { ...GRADE_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

/** `?grade=off` disables the colour grade pass (same-build A/B comparisons). */
export function requestedGradeMode(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    return new URLSearchParams(search).get('grade') === 'off' ? 'off' : 'on';
  } catch {
    return 'on';
  }
}

export const GRADE_SHADER = Object.freeze({
  name: 'IslandColorGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uNight: { value: 0.58 },
    uSaturation: { value: GRADE_PROFILES.low.saturation },
    uContrast: { value: GRADE_PROFILES.low.contrast },
    uVignette: { value: GRADE_PROFILES.low.vignette },
    uWarmth: { value: GRADE_PROFILES.low.warmth },
    uAspect: { value: 1.6 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  // Linear HDR in → linear HDR out; OutputPass tone maps afterwards.
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uNight;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uAspect;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = max(tex.rgb, vec3(0.0));
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));

      // Saturation around linear luminance.
      c = mix(vec3(luma), c, uSaturation);

      // Gentle S-curve contrast around a mid-linear pivot (0.18). Highlights
      // stay soft because ACES tone mapping compresses them afterwards.
      c = 0.18 * pow(c / 0.18, vec3(uContrast));

      // Split tone: warm sunset highlights and cool nighttime shadows.
      float day = 1.0 - uNight;
      float hi = smoothstep(0.1, 0.9, luma);
      float lo = 1.0 - smoothstep(0.0, 0.3, luma);
      c += vec3(1.0, 0.72, 0.46) * hi * uWarmth * (0.35 + 0.65 * day);
      c += vec3(0.55, 0.76, 1.0) * lo * uWarmth * 0.75 * (0.2 + 0.8 * uNight);

      // Subtle cool cast at night.
      c *= mix(vec3(1.0), vec3(0.9, 0.95, 1.08), uNight * 0.5);

      // Aspect-aware vignette (corners darker, centre untouched).
      vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.8), 1.0) * 1.42;
      float vig = 1.0 - uVignette * smoothstep(0.55, 1.25, length(q));
      c *= vig;

      gl_FragColor = vec4(c, tex.a);
    }
  `,
});

/** Apply profile uniforms to a ShaderPass whose `uniforms` were cloned from GRADE_SHADER. */
export function applyGradeProfile(pass, profile) {
  if (!pass?.uniforms) return;
  pass.uniforms.uSaturation.value = profile.saturation;
  pass.uniforms.uContrast.value = profile.contrast;
  pass.uniforms.uVignette.value = profile.vignette;
  pass.uniforms.uWarmth.value = profile.warmth;
}

/** Update only the night factor (0 = sunset dusk, 1 = deep night). */
export function setGradeNight(pass, night = 0.58) {
  if (!pass?.uniforms) return;
  const n = Math.min(1, Math.max(0, Number.isFinite(night) ? night : 0.58));
  pass.uniforms.uNight.value = n;
}

/** Keep the vignette aspect matched to the drawing buffer. */
export function setGradeAspect(pass, width, height) {
  if (!pass?.uniforms) return;
  const w = Number(width), h = Number(height);
  if (!(w > 0) || !(h > 0)) return;
  pass.uniforms.uAspect.value = w / h;
}

/** Expose the grade configuration for diagnostics. */
export function gradeDiagnostics(pass, { enabled = true, quality = 'low' } = {}) {
  const profile = gradeProfile(quality);
  return {
    enabled: Boolean(enabled),
    night: pass?.uniforms ? +pass.uniforms.uNight.value.toFixed(3) : 0,
    saturation: pass?.uniforms ? pass.uniforms.uSaturation.value : profile.saturation,
    contrast: pass?.uniforms ? pass.uniforms.uContrast.value : profile.contrast,
    vignette: pass?.uniforms ? pass.uniforms.uVignette.value : profile.vignette,
    warmth: pass?.uniforms ? pass.uniforms.uWarmth.value : profile.warmth,
    aspect: pass?.uniforms ? +pass.uniforms.uAspect.value.toFixed(3) : 1,
    quality,
  };
}
