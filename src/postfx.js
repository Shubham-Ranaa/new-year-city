import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ATMOSPHERE_PROFILES, GOD_RAYS_SHADER } from './atmosphere.js';
import { GRADE_SHADER, applyGradeProfile, gradeProfile, gradeDiagnostics, setGradeNight as applyGradeNight, setGradeAspect } from './grade.js';

/**
 * Post-processing profile for the emissive / night-glow pass.
 *
 * The scene renders linearly into a half-float HDR target; UnrealBloomPass
 * extracts pixels brighter than `threshold` (emissive lamps, windows, bulbs,
 * fireworks) and blurs them; OutputPass then applies the renderer's ACES tone
 * mapping and sRGB conversion. Keeping the pass enabled for both profiles
 * lets mobile (default battery-friendly quality) see the same warm glow with a
 * gentler, tighter bloom.
 */
export const BLOOM_PROFILES = Object.freeze({
  low: Object.freeze({ strength: 0.42, radius: 0.42, threshold: 0.9 }),
  high: Object.freeze({ strength: 0.82, radius: 0.62, threshold: 0.85 }),
});

/**
 * Ground-truth ambient occlusion (GTAO) profile.
 *
 * Radius is in world metres (characters are ~1.8 m tall, doors ~2 m). Both
 * profiles keep AO enabled; low renders the AO buffers at half resolution with
 * fewer samples so mobile stays affordable, high renders sharper contact
 * shading. `blendIntensity` above 1 deepens the occluded areas, which gives the
 * clearly visible grounding under buildings, trees, props and characters.
 */
export const AO_PROFILES = Object.freeze({
  low: Object.freeze({
    resolutionScale: 0.5,
    blendIntensity: 1.75,
    radius: 1.6,
    distanceExponent: 1.25,
    thickness: 1.6,
    scale: 2.0,
    samples: 8,
    pdRings: 3,
    pdRadius: 10,
    pdRadiusExponent: 1.5,
    pdSamples: 12,
  }),
  high: Object.freeze({
    resolutionScale: 0.75,
    blendIntensity: 1.95,
    radius: 2.2,
    distanceExponent: 1.3,
    thickness: 1.9,
    scale: 2.3,
    samples: 16,
    pdRings: 3,
    pdRadius: 12,
    pdRadiusExponent: 1.5,
    pdSamples: 16,
  }),
});

export const POSTFX_PASS_ORDER = Object.freeze(['render', 'ao', 'bloom', 'godrays', 'grade', 'output']);

/** MSAA samples for the HDR scene target; keeps edges smooth after bypassing direct-to-screen AA. */
export const HDR_MSAA_SAMPLES = 2;

const qualityKey = (quality) => (quality === 'high' ? 'high' : 'low');

export function bloomProfile(quality = 'low') {
  const key = qualityKey(quality);
  return { ...BLOOM_PROFILES[key] };
}

export function aoProfile(quality = 'low') {
  const key = qualityKey(quality);
  return { ...AO_PROFILES[key] };
}

/**
 * HDR bloom needs a float/half-float renderable target. Detect support so old
 * or restricted WebGL devices can fall back to direct rendering instead of a
 * black screen.
 */
export function supportsHDRPostFX(renderer) {
  const extensions = renderer?.extensions;
  if (!extensions || typeof extensions.has !== 'function') return false;
  if (extensions.has('EXT_color_buffer_float')) return true;
  if (extensions.has('EXT_color_buffer_half_float')) return true;
  return false;
}

/**
 * RenderPass that snapshots the scene-only draw statistics right after the
 * beauty pass, before AO/bloom's additional draws are counted.
 */
class MeasuredScenePass extends RenderPass {
  constructor(scene, camera) {
    super(scene, camera);
    this.stats = { sceneCalls: 0, sceneTriangles: 0, scenePoints: 0, sceneLines: 0 };
  }

  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    const info = renderer.info.render;
    this.stats = {
      sceneCalls: info.calls,
      sceneTriangles: info.triangles,
      scenePoints: info.points,
      sceneLines: info.lines,
    };
  }
}

/**
 * GTAO pass that reuses the shadow map rendered by the beauty pass during its
 * normal/depth override render. MeshNormalMaterial ignores shadows, so it does
 * not need to rebuild shadow maps a second time per frame.
 */
class IslandGTAOPass extends GTAOPass {
  _renderOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha) {
    const shadowMap = renderer.shadowMap;
    const autoUpdate = shadowMap?.autoUpdate ?? true;
    if (shadowMap) shadowMap.autoUpdate = false;
    try {
      super._renderOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha);
    } finally {
      if (shadowMap) shadowMap.autoUpdate = autoUpdate;
    }
  }
}

/**
 * Combine scene-pass stats with the totals accumulated across the whole
 * post-processing chain. Pure helper so pipeline accounting is unit-testable.
 */
export function summarizeRenderStats(sceneStats, totals) {
  const sceneCalls = Math.max(0, Number(sceneStats?.sceneCalls) || 0);
  const totalCalls = Math.max(sceneCalls, Number(totals?.calls) || 0);
  const sceneTriangles = Math.max(0, Number(sceneStats?.sceneTriangles) || 0);
  const totalTriangles = Math.max(sceneTriangles, Number(totals?.triangles) || 0);
  return {
    sceneCalls,
    sceneTriangles,
    scenePoints: Math.max(0, Number(sceneStats?.scenePoints) || 0),
    sceneLines: Math.max(0, Number(sceneStats?.sceneLines) || 0),
    totalCalls,
    totalTriangles,
    postCalls: totalCalls - sceneCalls,
    postTriangles: totalTriangles - sceneTriangles,
  };
}

/**
 * Build the HDR render + ambient occlusion + bloom + output chain.
 * Works with the existing WebGLRenderer settings (ACES tone mapping, sRGB output).
 */
export function createPostFX(renderer, scene, camera, { width, height, pixelRatio = renderer.getPixelRatio(), quality = 'low', gradeMode = 'on' } = {}) {
  if (!supportsHDRPostFX(renderer)) return null;
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const profile = bloomProfile(quality);
  const ao = aoProfile(quality);
  let currentQuality = qualityKey(quality);

  // HDR half-float target with MSAA: bloom needs values > 1 and smooth edges.
  const hdrTarget = new THREE.WebGLRenderTarget(safeWidth, safeHeight, {
    type: THREE.HalfFloatType,
    samples: HDR_MSAA_SAMPLES,
    depthBuffer: true,
  });
  hdrTarget.texture.name = 'IslandPostFX.hdr';

  const composer = new EffectComposer(renderer, hdrTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(safeWidth, safeHeight);

  const aoPass = new IslandGTAOPass(scene, camera, safeWidth, safeHeight, undefined, {
    radius: ao.radius,
    distanceExponent: ao.distanceExponent,
    thickness: ao.thickness,
    scale: ao.scale,
    samples: ao.samples,
  }, {
    rings: ao.pdRings,
    radius: ao.pdRadius,
    radiusExponent: ao.pdRadiusExponent,
    samples: ao.pdSamples,
  });
  aoPass.output = GTAOPass.OUTPUT.Default;
  aoPass.blendIntensity = ao.blendIntensity;

  const passes = {
    render: new MeasuredScenePass(scene, camera),
    ao: aoPass,
    bloom: new UnrealBloomPass(new THREE.Vector2(safeWidth, safeHeight), profile.strength, profile.radius, profile.threshold),
    godrays: new ShaderPass(GOD_RAYS_SHADER),
    grade: new ShaderPass(GRADE_SHADER),
    output: new OutputPass(),
  };
  // Colour-grade pass: cinematic saturation/contrast/split-tone/vignette.
  passes.grade.enabled = gradeMode !== 'off';
  applyGradeProfile(passes.grade, gradeProfile(quality));
  setGradeAspect(passes.grade, safeWidth, safeHeight);
  // God-rays pass: warm screen-space shafts from the projected sun in linear HDR.
  const initialGodRays = ATMOSPHERE_PROFILES[qualityKey(quality)].godRays;
  passes.godrays.material.defines.SAMPLES = initialGodRays.samples;
  passes.godrays.uniforms.uDensity.value = initialGodRays.density;
  passes.godrays.uniforms.uDecay.value = initialGodRays.decay;
  passes.godrays.uniforms.uThreshold.value = initialGodRays.threshold;
  passes.godrays.uniforms.uBandTop.value = initialGodRays.bandTop;
  passes.godrays.uniforms.uWeight.value = initialGodRays.weight;
  passes.godrays.uniforms.uStrength.value = 0;
  for (const key of POSTFX_PASS_ORDER) composer.addPass(passes[key]);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(safeWidth, safeHeight);

  // Compose setSize gives every pass the full render-target size. The AO pass
  // gets its own resolution scale so its GBuffer/AO/denoise targets stay cheap.
  function applyAOSize() {
    const ratio = composer._pixelRatio;
    const effectiveWidth = Math.max(1, Math.round(composer._width * ratio));
    const effectiveHeight = Math.max(1, Math.round(composer._height * ratio));
    const scale = AO_PROFILES[currentQuality].resolutionScale;
    passes.ao.setSize(
      Math.max(1, Math.round(effectiveWidth * scale)),
      Math.max(1, Math.round(effectiveHeight * scale)),
    );
  }
  applyAOSize();

  function setQuality(qualityName) {
    const key = qualityKey(qualityName);
    currentQuality = key;
    const nextBloom = BLOOM_PROFILES[key];
    passes.bloom.strength = nextBloom.strength;
    passes.bloom.radius = nextBloom.radius;
    passes.bloom.threshold = nextBloom.threshold;
    const nextAO = AO_PROFILES[key];
    passes.ao.blendIntensity = nextAO.blendIntensity;
    passes.ao.updateGtaoMaterial({
      radius: nextAO.radius,
      distanceExponent: nextAO.distanceExponent,
      thickness: nextAO.thickness,
      scale: nextAO.scale,
      samples: nextAO.samples,
    });
    passes.ao.updatePdMaterial({
      rings: nextAO.pdRings,
      radius: nextAO.pdRadius,
      radiusExponent: nextAO.pdRadiusExponent,
      samples: nextAO.pdSamples,
    });
    const nextGodRays = ATMOSPHERE_PROFILES[key].godRays;
    if (passes.godrays.material.defines.SAMPLES !== nextGodRays.samples) {
      passes.godrays.material.defines.SAMPLES = nextGodRays.samples;
      passes.godrays.material.needsUpdate = true;
    }
    passes.godrays.uniforms.uDensity.value = nextGodRays.density;
    passes.godrays.uniforms.uDecay.value = nextGodRays.decay;
    passes.godrays.uniforms.uThreshold.value = nextGodRays.threshold;
    passes.godrays.uniforms.uBandTop.value = nextGodRays.bandTop;
    passes.godrays.uniforms.uWeight.value = nextGodRays.weight;
    applyGradeProfile(passes.grade, gradeProfile(key));
    applyAOSize();
  }

  /** Update the night factor (0 = dusk, 1 = deep night) driving the grade split-tone. */
  function setGradeNight(night = 0.58) {
    applyGradeNight(passes.grade, night);
  }

  /** Enable/disable the colour-grade pass at runtime (same-build A/B checks). */
  function setGrade(enabled) {
    passes.grade.enabled = Boolean(enabled);
  }

  /** Update the sun position (screen UV) and intensity for this frame's god rays. */
  function setGodRays({ u = 0.5, v = 0.5, strength = 0 } = {}) {
    const g = passes.godrays;
    g.uniforms.uSunScreen.value.set(u, v);
    g.uniforms.uStrength.value = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0));
  }

  function setSize(nextWidth, nextHeight, nextPixelRatio) {
    const w = Math.max(1, Math.round(nextWidth));
    const h = Math.max(1, Math.round(nextHeight));
    if (nextPixelRatio !== undefined && Math.abs(nextPixelRatio - composer._pixelRatio) > 1e-4) {
      composer.setPixelRatio(nextPixelRatio);
    }
    composer.setSize(w, h);
    setGradeAspect(passes.grade, w, h);
    applyAOSize();
  }

  let lastStats = summarizeRenderStats(null, null);

  function render(deltaTime) {
    // Accumulate info across every pass so total draw calls are measurable;
    // restore Three's default auto-reset afterwards.
    const previousAutoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();
    composer.render(deltaTime);
    const totals = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    renderer.info.autoReset = previousAutoReset;
    lastStats = summarizeRenderStats(passes.render.stats, totals);
    return lastStats;
  }

  function dispose() {
    passes.ao.dispose();
    passes.bloom.dispose();
    passes.godrays.dispose();
    passes.grade.dispose();
    passes.output.dispose();
    composer.dispose();
    hdrTarget.dispose();
  }

  function diagnostics() {
    return {
      enabled: true,
      ao: {
        enabled: passes.ao.enabled,
        resolutionScale: AO_PROFILES[currentQuality].resolutionScale,
        blendIntensity: passes.ao.blendIntensity,
        radius: passes.ao.gtaoMaterial.uniforms.radius.value,
        thickness: passes.ao.gtaoMaterial.uniforms.thickness.value,
        scale: passes.ao.gtaoMaterial.uniforms.scale.value,
        samples: passes.ao.gtaoMaterial.defines.SAMPLES,
        output: passes.ao.output,
      },
      bloom: {
        strength: passes.bloom.strength,
        radius: passes.bloom.radius,
        threshold: passes.bloom.threshold,
        enabled: passes.bloom.enabled,
      },
      godrays: {
        enabled: passes.godrays.enabled !== false,
        samples: passes.godrays.material.defines.SAMPLES,
        density: passes.godrays.uniforms.uDensity.value,
        decay: passes.godrays.uniforms.uDecay.value,
        weight: passes.godrays.uniforms.uWeight.value,
        strength: passes.godrays.uniforms.uStrength.value,
        sunScreen: passes.godrays.uniforms.uSunScreen.value.toArray().map((n) => +n.toFixed(3)),
      },
      grade: gradeDiagnostics(passes.grade, { enabled: passes.grade.enabled !== false, quality: currentQuality }),
      passes: composer.passes.length,
      passOrder: [...POSTFX_PASS_ORDER],
      hdr: true,
      msaaSamples: HDR_MSAA_SAMPLES,
      quality: currentQuality,
    };
  }

  return {
    composer,
    passes,
    hdrTarget,
    render,
    setQuality,
    setSize,
    setGodRays,
    setGradeNight,
    setGrade,
    dispose,
    diagnostics,
    get stats() { return lastStats; },
    get profile() { return profile; },
  };
}
