import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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

export const POSTFX_PASS_ORDER = Object.freeze(['render', 'bloom', 'output']);

/** MSAA samples for the HDR scene target; keeps edges smooth after bypassing direct-to-screen AA. */
export const HDR_MSAA_SAMPLES = 2;

export function bloomProfile(quality = 'low') {
  const key = quality === 'high' ? 'high' : 'low';
  return { ...BLOOM_PROFILES[key] };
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
 * beauty pass, before bloom's full-screen passes add their own draw calls.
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
    bloomCalls: totalCalls - sceneCalls,
    bloomTriangles: totalTriangles - sceneTriangles,
  };
}

/**
 * Build the HDR render + bloom + output chain.
 * Works with the existing WebGLRenderer settings (ACES tone mapping, sRGB output).
 */
export function createPostFX(renderer, scene, camera, { width, height, pixelRatio = renderer.getPixelRatio(), quality = 'low' } = {}) {
  if (!supportsHDRPostFX(renderer)) return null;
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const profile = bloomProfile(quality);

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

  const passes = {
    render: new MeasuredScenePass(scene, camera),
    bloom: new UnrealBloomPass(new THREE.Vector2(safeWidth, safeHeight), profile.strength, profile.radius, profile.threshold),
    output: new OutputPass(),
  };
  for (const key of POSTFX_PASS_ORDER) composer.addPass(passes[key]);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(safeWidth, safeHeight);

  let currentProfile = profile;
  let currentQuality = quality === 'high' ? 'high' : 'low';

  function setQuality(qualityName) {
    const next = bloomProfile(qualityName);
    currentQuality = qualityName === 'high' ? 'high' : 'low';
    currentProfile = next;
    passes.bloom.strength = next.strength;
    passes.bloom.radius = next.radius;
    passes.bloom.threshold = next.threshold;
  }

  function setSize(nextWidth, nextHeight, nextPixelRatio) {
    const w = Math.max(1, Math.round(nextWidth));
    const h = Math.max(1, Math.round(nextHeight));
    if (nextPixelRatio !== undefined && Math.abs(nextPixelRatio - composer._pixelRatio) > 1e-4) {
      composer.setPixelRatio(nextPixelRatio);
    }
    composer.setSize(w, h);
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
    passes.bloom.dispose();
    passes.output.dispose();
    composer.dispose();
    hdrTarget.dispose();
  }

  function diagnostics() {
    return {
      enabled: true,
      bloom: {
        strength: passes.bloom.strength,
        radius: passes.bloom.radius,
        threshold: passes.bloom.threshold,
        enabled: passes.bloom.enabled,
      },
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
    dispose,
    diagnostics,
    get stats() { return lastStats; },
    get profile() { return currentProfile; },
  };
}
