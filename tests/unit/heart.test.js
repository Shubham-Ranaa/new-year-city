import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { HeartPhotos, loadPhotoSources } from '../../src/camera.js';
import { heartLayout, validatePhotoManifest } from '../../src/heartPhotos.js';

const sources = heartLayout(9).map((_, i) => ({ src: `./photos/memory-${String(i + 1).padStart(2, '0')}.webp`, alt: 'Our moment' }));
beforeEach(() => {
  vi.stubGlobal('window', { innerWidth: 1440, innerHeight: 960 });
  vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => {
    const texture = new THREE.Texture(); texture.image = { width: 1280, height: 720 };
    return texture;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('midnight heart composition', () => {
  it('settles every photo at its target, with a readable portrait adaptation', async () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const heart = new HeartPhotos(scene, sources);
    await heart.start();
    heart.update(12, camera);
    expect(heart.cards).toHaveLength(9);
    expect(Math.max(...heart.cards.map(card => card.position.distanceTo(card.userData.target)))).toBeLessThan(1e-10);
    expect(heart.cards.every(card => card.scale.x === 1 && card.material.opacity === 1)).toBe(true);
    expect(heart.group.position.x).toBe(12);
    heart.stop();
    window.innerWidth=390;window.innerHeight=844;
    await heart.start();heart.update(12,camera);
    expect(heart.group.position.x).toBe(3);
    expect(Math.abs(heart.cards[2].userData.target.x)).toBeLessThanOrEqual(16 * 1.8 * 0.67);
    heart.dispose();expect(scene.children).not.toContain(heart.group);
  });
  it('disposes late texture loads if the user leaves during startup', async () => {
    let resolve;const promise=new Promise(r=>{resolve=r;});
    THREE.TextureLoader.prototype.loadAsync.mockReturnValue(promise);
    const heart = new HeartPhotos(new THREE.Scene(), [{src:'./photos/memory-01.webp'}]);
    const starting=heart.start();heart.stop();
    const texture=new THREE.Texture();texture.image={width:3,height:2};const dispose=vi.spyOn(texture,'dispose');resolve(texture);await starting;
    expect(heart.cards).toHaveLength(0);expect(heart.group.visible).toBe(false);
    expect(dispose).toHaveBeenCalledOnce();
  });
  it('accepts only bounded local memory images, rejects traversal and duplicates', () => {
    expect(validatePhotoManifest([{src:'https://example.com/private.webp'},{src:'./photos/../../private.webp'},{src:'../photos/p.webp'},{src:'file:///C:/private.webp'},{src:'./photos/a.webp'},{src:'/photos/a.webp'},{src:'./photos/uploads.html'}])).toEqual([{src:'./photos/a.webp',alt:'One of our memories',placeholder:false},{src:'/photos/a.webp',alt:'One of our memories',placeholder:false}]);
    expect(validatePhotoManifest(null)).toEqual([]);
  });
  it('uses local provenance-safe fallback photos when the optional manifest is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok:false}));
    const result=await loadPhotoSources();expect(result).toHaveLength(9);
    expect(result.every(item=>item.src.startsWith('./photos/'))).toBe(true);
  });
});
