import * as THREE from 'three';
import { createPostFX } from './postfx.js';

export const SHADOW_PROFILES = Object.freeze({
  low: Object.freeze({ mapSize: 1024 }),
  high: Object.freeze({ mapSize: 2048 }),
});

export function shadowProfile(quality = 'low') {
  return { ...SHADOW_PROFILES[quality === 'high' ? 'high' : 'low'] };
}

const skyVertex = `
  varying float vHeight;
  void main(){ vHeight = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
`;
const skyFragment = `
  varying float vHeight;
  uniform float uNight;
  void main(){
    vec3 sunset = mix(vec3(0.74,0.35,0.26),vec3(0.19,0.29,0.43),uNight);
    vec3 zenith = mix(vec3(0.12,0.26,0.39),vec3(0.018,0.045,0.105),uNight);
    float h = smoothstep(-0.04,0.57,vHeight);
    vec3 color = mix(sunset,zenith,h);
    float horizon = exp(-abs(vHeight)*13.0)*(1.0-uNight)*0.14;
    // The sky palette is authored in display-referred terms; linearise before
    // writing to the HDR target so OutputPass tone mapping keeps the same look.
    gl_FragColor=vec4(pow(clamp(color+vec3(1.0,0.51,0.23)*horizon,0.0,1.0),vec3(2.2)),1.0);
  }
`;

const waterVertex = `
  uniform float uTime;
  varying vec2 vWorld;
  varying float vRipple;
  varying float vDepth;
  void main(){
    vec3 p=position;
    float wave=sin(p.x*0.068+uTime*0.62)*0.12+cos(p.y*0.087-uTime*0.51)*0.10+sin((p.x+p.y)*0.12+uTime)*0.035;
    p.z=wave;
    vec4 world=modelMatrix*vec4(p,1.0);
    vec4 mv=viewMatrix*world;
    vWorld=world.xz; vRipple=wave; vDepth=-mv.z;
    gl_Position=projectionMatrix*mv;
  }
`;
const waterFragment = `
  uniform float uTime;
  uniform float uNight;
  uniform vec3 uFog;
  varying vec2 vWorld;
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
    float fog=1.0-exp(-vDepth*0.0012);
    color=mix(color,uFog,clamp(fog,0.0,0.97));
    // Match the display-referred water palette after OutputPass tone mapping.
    gl_FragColor=vec4(pow(clamp(color,0.0,1.0),vec3(2.2)),0.96);
  }
`;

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

  const hemisphere = new THREE.HemisphereLight('#abc9dc', '#6e6652', 1.4);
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

  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: { uNight: { value: 0.44 } }, vertexShader: skyVertex, fragmentShader: skyFragment,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(650, 32, 20), skyMaterial);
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

  const waterMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uNight: { value: 0.44 }, uFog: { value: new THREE.Color('#66727e') } },
    vertexShader: waterVertex, fragmentShader: waterFragment, transparent: false,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600, 140, 140), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.6;
  scene.add(water);

  let night = 0.44;
  const fogDay = new THREE.Color('#66727e');
  const fogNight = new THREE.Color('#172d48');
  const sunDay = new THREE.Color('#ffd3a4');
  const sunNight = new THREE.Color('#b3c4ef');
  const waterGeoHigh = water.geometry;
  const waterGeoLow = new THREE.PlaneGeometry(1600, 1600, 55, 55);

  const initialPixelRatio = Math.min(devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1.5);
  const post = createPostFX(renderer, scene, camera, {
    width: innerWidth, height: innerHeight, pixelRatio: initialPixelRatio, quality: settings.quality,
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
    water.geometry = quality === 'high' ? waterGeoHigh : waterGeoLow;
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== shadow.mapSize) {
      sun.shadow.mapSize.set(shadow.mapSize, shadow.mapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    shadows.mapSize = shadow.mapSize;
    shadows.quality = quality;
    post?.setQuality(quality);
    resize();
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    post?.setSize(innerWidth, innerHeight, renderer.getPixelRatio());
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  applyQuality(settings);

  const renderStats = { sceneCalls: 0, sceneTriangles: 0, scenePoints: 0, sceneLines: 0, totalCalls: 0, totalTriangles: 0, postCalls: 0, postTriangles: 0 };
  const postfx = post ? post.diagnostics() : { enabled: false, reason: 'hdr-unsupported', passes: 0 };
  const engine = {
    scene, camera, renderer, resize, applyQuality, renderStats, postfx, shadows,
    render(deltaTime = 0) {
      if (post) {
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
      waterMaterial.uniforms.uNight.value = night;
      waterMaterial.uniforms.uTime.value = reducedMotion ? 1 : elapsed;
      sunDisk.material.opacity = Math.max(0.03, (1 - night) * 1.15);
      stars.material.opacity = 0.2 + night * 0.65;
      sun.color.copy(sunDay).lerp(sunNight, night);
      // Strong directional key vs. ambient fill so cast shadows read clearly
      // instead of being washed out by hemisphere light.
      sun.intensity = 4.4 - night * 1.9;
      hemisphere.intensity = 0.95 - night * 0.15;
      scene.fog.color.copy(fogDay).lerp(fogNight, night);
      waterMaterial.uniforms.uFog.value.copy(scene.fog.color);
      stars.rotation.y = reducedMotion ? 0 : elapsed * 0.0007;
    },
    dispose() { observer.disconnect(); renderer.setAnimationLoop(null); post?.dispose(); renderer.dispose(); },
  };
  return engine;
}
