import * as THREE from 'three';
import { createPostFX } from './postfx.js';
import {
  SKY_SUN_DIRECTION,
  ENVIRONMENT_NIGHT,
  createSkyMaterial,
  createSkyEnvironment,
  environmentIntensity,
  environmentSize,
} from './environment.js';
import { createWater } from './water.js';
import { createAtmosphere, requestedAtmosphereMode, sunScreenState } from './atmosphere.js';
import { requestedGradeMode } from './grade.js';

export const SHADOW_PROFILES = Object.freeze({
  low: Object.freeze({ mapSize: 1024 }),
  high: Object.freeze({ mapSize: 2048 }),
});

export function shadowProfile(quality = 'low') {
  return { ...SHADOW_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

/** `?water=legacy` renders the previous ripple-only ocean (used for A/B checks/fallback). */
export function requestedWaterMode(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    return new URLSearchParams(search).get('water') === 'legacy' ? 'legacy' : 'auto';
  } catch {
    return 'auto';
  }
}

export function createScene(container, settings) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#66727e', 0.0025);
  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 1600);
  camera.position.set(96, 62, 123);
  camera.lookAt(0, 0, 15);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.setAttribute('aria-label', 'Our New Year Island interactive 3D world');
  renderer.domElement.id = 'world-canvas';
  container.replaceChildren(renderer.domElement);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Procedural HDRI environment: bake the sunset sky + clouds + sun halo into a
  // PMREM probe. Every PBR material (island + characters) uses it for ambient
  // irradiance and reflections; the visible sky dome below shares its shader.
  const environment = createSkyEnvironment(renderer, { size: environmentSize(settings.quality) });
  if (environment) {
    scene.environment = environment.texture;
    scene.environmentIntensity = environmentIntensity(ENVIRONMENT_NIGHT);
  }
  const ibl = {
    enabled: Boolean(environment),
    source: environment ? 'procedural-sky-pmrem' : 'none',
    size: environment?.size ?? 0,
    intensity: scene.environmentIntensity ?? 0,
    night: ENVIRONMENT_NIGHT,
    prefiltered: true,
  };

  const hemisphere = new THREE.HemisphereLight('#abc9dc', '#6e6652', 0.85);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight('#ffd3a4', 3.2);
  // Sun comes from the low sunset disk behind the town (north-west), so long
  // soft shadows fall toward the camera across the plaza, road and grass and
  // are clearly visible from the default gameplay view.
  sun.position.set(-70, 95, -55);
  sun.castShadow = true;
  // Shadow resolution is chosen per quality profile in applyQuality(); both
  // low (mobile-first default) and high render soft PCF shadows.
  sun.shadow.mapSize.set(SHADOW_PROFILES.low.mapSize, SHADOW_PROFILES.low.mapSize);
  sun.shadow.camera.left = -72; sun.shadow.camera.right = 72;
  sun.shadow.camera.top = 72; sun.shadow.camera.bottom = -72;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.0009; sun.shadow.normalBias = 0.045;
  scene.add(sun);
  const rim = new THREE.DirectionalLight('#8dafff', 0.6);
  rim.position.set(60, 30, -70);
  scene.add(rim);

  const skyMaterial = createSkyMaterial({ night: ENVIRONMENT_NIGHT });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(650, 48, 24), skyMaterial);
  scene.add(sky);
  const sunDisk = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 16), new THREE.MeshBasicMaterial({ color: '#ffd2a2', transparent: true, opacity: 0.82, fog: false }));
  sunDisk.position.set(-165, 27, -220);
  scene.add(sunDisk);
  const starPositions = [];
  let seed = 22;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 550; i += 1) {
    const angle = random() * Math.PI * 2;
    const y = 70 + random() * 460;
    const radius = Math.sqrt(610 * 610 - y * y);
    starPositions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: '#ffe3ca', size: 0.9, transparent: true, opacity: 0.65, depthWrite: false, fog: false }));
  scene.add(stars);

  // Ocean: Gerstner waves + planar reflection + flow-map foam (or legacy ripple).
  const waterMode = requestedWaterMode();
  const water = createWater({
    renderer, scene, camera, quality: settings.quality, mode: waterMode,
    width: innerWidth, height: innerHeight,
  });
  const waterMaterial = water.material;
  const waterUniforms = water.uniforms;

  // Atmosphere: lamp halos + shoreline mist (3D layers) and god-ray settings;
  // the god-rays pass itself lives in postfx and receives the sun position each frame.
  const atmosphere = createAtmosphere({
    scene, camera, quality: settings.quality, mode: requestedAtmosphereMode(),
  });

  let night = ENVIRONMENT_NIGHT;
  const fogDay = new THREE.Color('#66727e');
  const fogNight = new THREE.Color('#172d48');
  const sunDay = new THREE.Color('#ffd3a4');
  const sunNight = new THREE.Color('#b3c4ef');

  const initialPixelRatio = Math.min(devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1.5);
  const post = createPostFX(renderer, scene, camera, {
    width: innerWidth, height: innerHeight, pixelRatio: initialPixelRatio, quality: settings.quality,
    gradeMode: requestedGradeMode(),
  });

  const shadows = { enabled: true, type: 'PCFSoftShadowMap', mapSize: SHADOW_PROFILES.low.mapSize, quality: 'low' };

  function applyQuality(nextSettings) {
    const quality = nextSettings.quality === 'high' ? 'high' : 'low';
    const pixelRatio = Math.min(devicePixelRatio || 1, quality === 'high' ? 2 : 1.5);
    renderer.setPixelRatio(pixelRatio);
    // Soft directional shadows stay on for mobile-first low quality too; only
    // the map resolution changes between profiles.
    const shadow = shadowProfile(quality);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== shadow.mapSize) {
      sun.shadow.mapSize.set(shadow.mapSize, shadow.mapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    shadows.mapSize = shadow.mapSize;
    shadows.quality = quality;
    post?.setQuality(quality);
    water.setQuality(quality);
    atmosphere.setQuality(quality);
    resize();
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    post?.setSize(innerWidth, innerHeight, renderer.getPixelRatio());
    water.setSize(innerWidth, innerHeight);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  applyQuality(settings);

  const renderStats = { sceneCalls: 0, sceneTriangles: 0, scenePoints: 0, sceneLines: 0, totalCalls: 0, totalTriangles: 0, postCalls: 0, postTriangles: 0 };
  const postfx = post ? post.diagnostics() : { enabled: false, reason: 'hdr-unsupported', passes: 0 };
  const engine = {
    scene, camera, renderer, resize, applyQuality, renderStats, postfx, shadows, ibl,
    get night() { return night; },
    get water() { return water.diagnostics(); },
    get waterUniforms() { return waterUniforms; },
    get atmosphere() { return atmosphere.diagnostics(); },
    setAtmosphere(enabled) { atmosphere.setEnabled(enabled); },
    setGrade(enabled) { post?.setGrade(enabled); },
    render(deltaTime = 0) {
      // Planar reflection is rendered before the beauty/post chain; info resets
      // afterwards so draw-call statistics still describe the main scene pass.
      camera.updateMatrixWorld();
      water.updateReflection();
      if (post) {
        const sunState = sunScreenState(camera, sunDisk.position);
        post.setGodRays({ u: sunState.u, v: sunState.v, strength: atmosphere.godRaysStrength(sunState.visible) });
        Object.assign(renderStats, post.render(deltaTime));
        Object.assign(postfx, post.diagnostics());
        return;
      }
      // Fallback for devices without float render targets: direct rendering, no AO/bloom.
      renderer.render(scene, camera);
      const info = renderer.info.render;
      renderStats.sceneCalls = info.calls; renderStats.totalCalls = info.calls;
      renderStats.sceneTriangles = info.triangles; renderStats.totalTriangles = info.triangles;
      renderStats.scenePoints = info.points; renderStats.sceneLines = info.lines;
      renderStats.postCalls = 0; renderStats.postTriangles = 0;
    },
    update(dt, elapsed, targetNight = 0.55, reducedMotion = false) {
      night = THREE.MathUtils.lerp(night, targetNight, Math.min(1, dt * 0.12));
      skyMaterial.uniforms.uNight.value = night;
      waterUniforms.uNight.value = night;
      waterUniforms.uTime.value = reducedMotion ? 0.35 : elapsed;
      sunDisk.material.opacity = Math.max(0.03, (1 - night) * 1.15);
      stars.material.opacity = 0.2 + night * 0.65;
      sun.color.copy(sunDay).lerp(sunNight, night);
      // Strong directional key; the baked IBL probe now provides most ambient
      // light, so hemisphere fill is reduced to keep shadows/contact readable.
      sun.intensity = 4.4 - night * 2.7;
      hemisphere.intensity = 0.42 - night * 0.12;
      if (environment) {
        const intensity = environmentIntensity(night);
        scene.environmentIntensity = intensity;
        ibl.intensity = intensity;
        ibl.night = night;
      }
      scene.fog.color.copy(fogDay).lerp(fogNight, night);
      waterUniforms.uFog.value.copy(scene.fog.color);
      atmosphere.update(dt, elapsed, night, reducedMotion);
      post?.setGradeNight(night);
      stars.rotation.y = reducedMotion ? 0 : elapsed * 0.0007;
    },
    dispose() {
      observer.disconnect(); renderer.setAnimationLoop(null); post?.dispose();
      water.dispose(); atmosphere.dispose(); environment?.target.dispose(); renderer.dispose();
    },
  };
  return engine;
}
