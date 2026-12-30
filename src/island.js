import * as THREE from 'three';
import { UNIT_GEOMETRY, instanceStatic, renderableStats } from './instancing.js';
import { applyProceduralPattern, cachedProceduralPatterns } from './proceduralTextures.js';
import { createFractalForest } from './trees.js';

const materials = new Map();
function material(color, options = {}) {
  const key = `${color}:${JSON.stringify(options)}`;
  if (!materials.has(key)) {
    const { pattern, ...params } = options;
    const created = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...params });
    if (pattern) {
      created.userData.proceduralPattern = pattern;
      applyProceduralPattern(created, pattern);
    }
    materials.set(key, created);
  }
  return materials.get(key);
}
function mesh(geometry, mat, parent, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, mat);
  object.position.set(x, y, z); object.castShadow = true; object.receiveShadow = true;
  parent.add(object); return object;
}
function box(parent, width, height, depth, mat, x = 0, y = 0, z = 0) {
  const object = mesh(UNIT_GEOMETRY.box(), mat, parent, x, y, z);
  object.scale.set(width, height, depth); return object;
}
function cylinder(parent, top, bottom, height, mat, x = 0, y = 0, z = 0, segments = 16) {
  const object = mesh(UNIT_GEOMETRY.cylinder(top, bottom, segments), mat, parent, x, y, z);
  object.scale.set(bottom, height, bottom); return object;
}
function sphere(parent, radius, mat, x = 0, y = 0, z = 0, detail = 1) {
  const object = mesh(UNIT_GEOMETRY.sphere(detail), mat, parent, x, y, z);
  object.scale.setScalar(radius); return object;
}

// ---- High-poly detail helpers (all shared instanced primitives) ------------
const detailStats = { pieces: 0, chamfers: 0, rings: 0, beams: 0 };
function resetDetailStats() { detailStats.pieces = 0; detailStats.chamfers = 0; detailStats.rings = 0; detailStats.beams = 0; }
function chamfer(parent, width, height, depth, mat, x = 0, y = 0, z = 0) {
  const object = mesh(UNIT_GEOMETRY.chamferBox(), mat, parent, x, y, z);
  object.scale.set(width, height, depth);
  detailStats.pieces += 1; detailStats.chamfers += 1;
  return object;
}
function toroid(parent, radius, tube, mat, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, radial = 6, tubular = 20) {
  const object = mesh(UNIT_GEOMETRY.torus(tube / radius, radial, tubular), mat, parent, x, y, z);
  object.scale.setScalar(radius);
  object.rotation.set(rx, ry, 0);
  detailStats.pieces += 1; detailStats.rings += 1;
  return object;
}
function beam(parent, from, to, radius, mat, taper = 0.62, segments = 6) {
  const length = from.distanceTo(to);
  const object = mesh(UNIT_GEOMETRY.cylinder(taper, 1, segments), mat, parent, (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  object.scale.set(radius, length, radius);
  object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(to, from).normalize());
  detailStats.pieces += 1; detailStats.beams += 1;
  return object;
}
function detailCylinder(parent, top, bottom, height, mat, x = 0, y = 0, z = 0, segments = 16) { detailStats.pieces += 1; return cylinder(parent, top, bottom, height, mat, x, y, z, segments); }
function detailSphere(parent, radius, mat, x = 0, y = 0, z = 0, detail = 1) { detailStats.pieces += 1; return sphere(parent, radius, mat, x, y, z, detail); }
function detailBox(parent, width, height, depth, mat, x = 0, y = 0, z = 0) { detailStats.pieces += 1; return box(parent, width, height, depth, mat, x, y, z); }
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
function groupAt(parent, x, z, rotation = 0) {
  const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = rotation; parent.add(group); return group;
}
let randomSeed = 1729;
function random() { randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0; return randomSeed / 4294967296; }

function makeSign(parent, title, subtitle, x, z, rotation = 0) {
  const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = 230;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#183844'; ctx.fillRect(0, 0, 768, 230);
  ctx.strokeStyle = '#ceae79'; ctx.lineWidth = 3; ctx.strokeRect(16, 16, 736, 198);
  ctx.textAlign = 'center'; ctx.fillStyle = '#f8debb'; ctx.font = '50px Georgia'; ctx.fillText(title, 384, 108);
  ctx.fillStyle = '#aebec1'; ctx.font = '18px sans-serif'; ctx.fillText(subtitle, 384, 160);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const group = groupAt(parent, x, z, rotation);
  const post = material('#654a32', { pattern: 'wood' }); const rim = material('#b59469', { pattern: 'wood' }); const gold = material('#d9b779', { metalness: 0.42, roughness: 0.45, pattern: 'metal' });
  cylinder(group, 0.07, 0.1, 2.3, post, -2.3, 1.15); cylinder(group, 0.07, 0.1, 2.3, post, 2.3, 1.15);
  chamfer(group, 5.34, 1.84, 0.14, rim, 0, 2.1, -0.08);
  mesh(new THREE.PlaneGeometry(5, 1.5), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.87, side: THREE.DoubleSide }), group, 0, 2.1, 0);
  for (const px of [-2.3, 2.3]) {
    chamfer(group, 0.36, 0.16, 0.36, rim, px, 0.08, 0);
    chamfer(group, 0.3, 0.1, 0.3, gold, px, 2.34, 0);
    detailSphere(group, 0.1, gold, px, 2.46, 0, 1);
  }
  return group;
}

function makeClockFace(parent, x, y, z, rotation) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#182e46'; ctx.beginPath(); ctx.arc(256, 256, 245, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#eac48b'; ctx.lineWidth = 8; ctx.stroke();
  for (let i = 0; i < 12; i += 1) {
    const a = i / 12 * Math.PI * 2;
    const outer = 215, inner = i % 3 === 0 ? 181 : 198;
    ctx.strokeStyle = i % 3 === 0 ? '#f9ddb0' : '#bda47d'; ctx.lineWidth = i % 3 === 0 ? 6 : 3;
    ctx.beginPath(); ctx.moveTo(256 + Math.sin(a) * inner, 256 - Math.cos(a) * inner); ctx.lineTo(256 + Math.sin(a) * outer, 256 - Math.cos(a) * outer); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Group(); face.position.set(x, y, z); face.rotation.y = rotation; parent.add(face);
  mesh(new THREE.PlaneGeometry(4.5, 4.5), new THREE.MeshBasicMaterial({ map: texture, transparent: true }), face);
  // gilded bezel ring around the dial
  toroid(face, 2.32, 0.1, material('#d9b779', { metalness: 0.42, roughness: 0.45, pattern: 'metal' }), 0, 0, 0.03, 0, 0, 8, 40);
  const hour = new THREE.Group(); hour.position.z = 0.035; hour.userData.excludeInstancing = true; face.add(hour);
  box(hour, 0.17, 1.37, 0.04, new THREE.MeshBasicMaterial({ color: '#f8deb1' }), 0, 0.57);
  const minute = new THREE.Group(); minute.position.z = 0.065; minute.userData.excludeInstancing = true; face.add(minute);
  box(minute, 0.1, 1.95, 0.04, new THREE.MeshBasicMaterial({ color: '#ffe5b9' }), 0, 0.86);
  return { hour, minute };
}

function makeTower(root) {
  const tower = groupAt(root, 0, -7);
  const stone = material('#d4c4a4', { pattern: 'stone' }); const lightStone = material('#e9d6b4', { pattern: 'stone' }); const darkStone = material('#b9a98a', { pattern: 'stone' }); const roof = material('#274455', { pattern: 'roof' }); const gold = material('#d9b779', { metalness: 0.42, roughness: 0.45, pattern: 'metal' });
  // stepped square plinth under the octagonal pedestal
  chamfer(tower, 8.8, 0.32, 8.8, darkStone, 0, 0.16);
  chamfer(tower, 7.4, 0.3, 7.4, stone, 0, 0.45);
  cylinder(tower, 3.8, 4.1, 0.55, stone, 0, 0.27, 0, 8);
  box(tower, 4.6, 10.3, 4.6, stone, 0, 5.4);
  // moulded string courses wrap the shaft
  for (const y of [3.3, 6.45, 9.3]) chamfer(tower, 4.86, 0.24, 4.86, lightStone, 0, y, 0);
  // corner pilasters with bases and capitals
  for (const x of [-2.05, 2.05]) for (const z of [-2.05, 2.05]) {
    detailCylinder(tower, 0.22, 0.29, 10.4, lightStone, x, 5.4, z, 12);
    chamfer(tower, 0.72, 0.46, 0.72, lightStone, x, 0.86, z);
    chamfer(tower, 0.76, 0.42, 0.76, lightStone, x, 9.94, z);
  }
  // dentil frieze under the main cornice
  for (let i = 0; i < 9; i += 1) {
    const t = -2.0 + i * 0.5;
    for (const side of [-1, 1]) {
      chamfer(tower, 0.3, 0.26, 0.24, lightStone, t, 9.97, side * 2.32);
      chamfer(tower, 0.24, 0.26, 0.3, lightStone, side * 2.32, 9.97, t);
    }
  }
  box(tower, 5.2, 0.38, 5.2, lightStone, 0, 10.25);
  chamfer(tower, 5.62, 0.26, 5.62, lightStone, 0, 10.52);
  box(tower, 5.15, 4.55, 5.15, roof, 0, 12.7);
  // clock-stage corner pilasters with gold collars
  for (const x of [-2.5, 2.5]) for (const z of [-2.5, 2.5]) {
    chamfer(tower, 0.34, 4.6, 0.34, lightStone, x, 12.7, z);
    chamfer(tower, 0.42, 0.26, 0.42, gold, x, 14.86, z);
  }
  const clockFaces = [
    makeClockFace(tower, 0, 12.7, 2.61, 0), makeClockFace(tower, 0, 12.7, -2.61, Math.PI),
    makeClockFace(tower, 2.61, 12.7, 0, Math.PI / 2), makeClockFace(tower, -2.61, 12.7, 0, -Math.PI / 2),
  ];
  // eave brackets under the gold cornice
  for (let i = -2; i <= 2; i += 1) {
    for (const side of [-1, 1]) {
      chamfer(tower, 0.32, 0.3, 0.2, gold, i * 1.12, 14.92, side * 2.56);
      chamfer(tower, 0.2, 0.3, 0.32, gold, side * 2.56, 14.92, i * 1.12);
    }
  }
  box(tower, 5.6, 0.3, 5.6, gold, 0, 15.13);
  chamfer(tower, 5.94, 0.22, 5.94, gold, 0, 15.36);
  const spire = cylinder(tower, 0, 4.2, 5.5, roof, 0, 18, 0, 4); spire.rotation.y = Math.PI / 4;
  // gilded hip ribs along the spire edges
  const spireEdge = 4.2 * Math.SQRT1_2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(tower, v3(0, 20.62, 0), v3(sx * spireEdge, 15.4, sz * spireEdge), 0.085, gold);
  // dressed windows on the camera-facing side
  for (let floor = 0; floor < 3; floor += 1) {
    const y = 2.0 + floor * 2.6;
    chamfer(tower, 0.18, 1.98, 0.16, lightStone, -0.6, y, 2.36);
    chamfer(tower, 0.18, 1.98, 0.16, lightStone, 0.6, y, 2.36);
    chamfer(tower, 1.44, 0.16, 0.26, lightStone, 0, y - 0.98, 2.38);
    chamfer(tower, 1.46, 0.2, 0.18, lightStone, 0, y + 0.98, 2.36);
    chamfer(tower, 0.22, 0.3, 0.15, gold, 0, y + 0.9, 2.4);
    const windowMat = material('#f7c987', { emissive: '#ffbe73', emissiveIntensity: 1.9, roughness: 0.4 });
    box(tower, 1.05, 1.8, 0.08, windowMat, 0, y, 2.34);
  }
  // carved stone plaque between the pedestal and the first window
  chamfer(tower, 1.7, 0.46, 0.12, lightStone, 0, 0.86, 2.36);
  chamfer(tower, 1.44, 0.28, 0.08, gold, 0, 0.86, 2.42);
  for (const sx of [-1, 1]) detailSphere(tower, 0.08, gold, sx * 1.0, 0.86, 2.42, 1);
  const light = new THREE.PointLight('#ffd396', 12, 27, 2); light.position.set(0, 10, 4); tower.add(light);
  cylinder(tower, 0, 0.14, 2.0, gold, 0, 21.1, 0, 6);
  toroid(tower, 0.21, 0.06, gold, 0, 20.86, 0, Math.PI / 2);
  sphere(tower, 0.26, gold, 0, 22.1, 0, 2);
  // weather vane rod, crossbar and ball above the finial
  beam(tower, v3(0, 22.34, 0), v3(0, 23.3, 0), 0.032, gold);
  chamfer(tower, 1.0, 0.045, 0.045, gold, 0, 23.05, 0);
  chamfer(tower, 0.045, 0.045, 0.66, gold, 0, 23.05, 0);
  detailSphere(tower, 0.065, gold, 0, 23.32, 0, 0);
  return { tower, clockFaces };
}

function makeHouse(root, colliders, { x, z, width: w, depth: d, height: h, color, roof = '#784e4b', rotation = 0, shop = false }) {
  const house = groupAt(root, x, z, rotation);
  const walls = material(color, { pattern: 'plaster' }); const trim = material('#ead9b9', { pattern: 'plaster' }); const roofMat = material(roof, { pattern: 'roof' }); const warm = material('#f6cc86', { emissive: '#ffbd72', emissiveIntensity: 1.75, roughness: 0.45 });
  const stone = material('#c6b598', { pattern: 'stone' }); const wood = material('#6b5039', { pattern: 'wood' }); const gold = material('#d9b779', { metalness: 0.42, roughness: 0.45, pattern: 'metal' });
  box(house, w, h, d, walls, 0, h / 2);
  // chamfered stone plinth with a moulded cap
  chamfer(house, w + 0.34, 0.5, d + 0.34, stone, 0, 0.25);
  chamfer(house, w + 0.54, 0.14, d + 0.54, trim, 0, 0.57);
  // staggered quoin blocks on the four corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const bh = (h - 0.7) / 3; const y = 0.64 + bh * (i + 0.5);
      const s = i % 2 === 0 ? 0.5 : 0.34;
      chamfer(house, s, bh - 0.07, s, trim, sx * (w / 2 - s / 2 + 0.07), y, sz * (d / 2 - s / 2 + 0.07));
    }
  }
  // belt course, eave fascia and rafter tails
  chamfer(house, w + 0.18, 0.18, d + 0.18, trim, 0, h * 0.56);
  chamfer(house, w + 0.56, 0.2, d + 0.56, trim, 0, h + 0.03);
  for (let i = 0; i < 5; i += 1) {
    const rx = -w * 0.36 + i * w * 0.18;
    chamfer(house, 0.16, 0.15, 0.72, trim, rx, h - 0.17, d / 2 + 0.26);
    chamfer(house, 0.16, 0.15, 0.72, trim, rx, h - 0.17, -d / 2 - 0.26);
  }
  const roofMesh = cylinder(house, 0, Math.max(w, d) * 0.75, 2.4, roofMat, 0, h + 1.17, 0, 4); roofMesh.rotation.y = Math.PI / 4; roofMesh.scale.z *= d / w;
  // hip ridges and an apex finial
  const ridge = Math.max(w, d) * 0.75 * Math.SQRT1_2;
  const ridgeZ = ridge * (d / w);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(house, v3(0, h + 2.35, 0), v3(sx * ridge, h - 0.02, sz * ridgeZ), 0.085, trim);
  detailCylinder(house, 0.05, 0.075, 0.55, trim, 0, h + 2.65, 0, 6);
  detailSphere(house, 0.16, gold, 0, h + 2.98, 0, 1);
  // windows with sills, lintels and wooden shutters
  for (const side of [-1, 1]) {
    const xw = side * w * 0.26;
    box(house, 1.15, 1.4, 0.08, trim, xw, h - 1.35, d / 2 + 0.025);
    box(house, 0.91, 1.17, 0.1, warm, xw, h - 1.34, d / 2 + 0.08);
    box(house, 0.07, 1.18, 0.06, trim, xw, h - 1.34, d / 2 + 0.14);
    box(house, 0.91, 0.06, 0.06, trim, xw, h - 1.34, d / 2 + 0.14);
    chamfer(house, 1.32, 0.14, 0.28, trim, xw, h - 2.0, d / 2 + 0.1);
    chamfer(house, 1.36, 0.16, 0.16, trim, xw, h - 0.66, d / 2 + 0.07);
    chamfer(house, 0.3, 1.34, 0.06, wood, xw - 0.74, h - 1.34, d / 2 + 0.055);
    chamfer(house, 0.3, 1.34, 0.06, wood, xw + 0.74, h - 1.34, d / 2 + 0.055);
  }
  // door with jambs, lintel and a stone step
  box(house, 1.25, 2.05, 0.08, material('#415866', { pattern: 'wood' }), 0, 1.02, d / 2 + 0.06);
  sphere(house, 0.055, material('#dcba73', { metalness: 0.6 }), 0.4, 1.03, d / 2 + 0.14, 0);
  chamfer(house, 0.16, 2.16, 0.22, trim, -0.72, 1.06, d / 2 + 0.08);
  chamfer(house, 0.16, 2.16, 0.22, trim, 0.72, 1.06, d / 2 + 0.08);
  chamfer(house, 1.62, 0.22, 0.26, trim, 0, 2.22, d / 2 + 0.08);
  chamfer(house, 1.5, 0.14, 0.54, stone, 0, 0.12, d / 2 + 0.36);
  // flower box under the left window
  chamfer(house, 1.02, 0.22, 0.3, wood, -w * 0.26, h - 2.24, d / 2 + 0.3);
  for (let i = 0; i < 4; i += 1) detailSphere(house, 0.15, material('#7d9a63', { pattern: 'foliage' }), -w * 0.26 - 0.33 + i * 0.22, h - 2.04, d / 2 + 0.3, 0);
  for (let i = 0; i < 2; i += 1) detailSphere(house, 0.085, material('#e7b2a6'), -w * 0.26 - 0.2 + i * 0.4, h - 1.9, d / 2 + 0.34, 0);
  // corbelled cornice under the eave
  chamfer(house, w + 0.14, 0.18, d + 0.14, trim, 0, h - 0.2, 0);
  // chimney with a chamfered cap and pot
  box(house, 0.68, 2.0, 0.78, walls, w * 0.3, h + 1.65, -d * 0.14);
  chamfer(house, 0.92, 0.16, 1.02, stone, w * 0.3, h + 2.74, -d * 0.14);
  detailCylinder(house, 0.13, 0.16, 0.36, wood, w * 0.3, h + 2.98, -d * 0.14, 8);
  if (shop) {
    box(house, w * 0.92, 0.16, 1.8, material('#d9ab87', { pattern: 'plaster' }), 0, 2.72, d / 2 + 0.73).rotation.x = 0.11;
    for (let i = -2; i <= 2; i += 1) box(house, w / 7, 0.025, 1.81, trim, i * w / 5.4, 2.82, d / 2 + 0.74).rotation.x = 0.11;
    box(house, w * 0.72, 0.52, 0.11, roofMat, 0, 3.48, d / 2 + 0.09);
    for (const sx of [-1, 1]) {
      detailCylinder(house, 0.05, 0.07, 2.6, wood, sx * w * 0.43, 1.3, d / 2 + 1.52, 8);
      detailSphere(house, 0.12, material('#ffdf9f', { emissive: '#ffc27a', emissiveIntensity: 2.4, roughness: 0.4 }), sx * w * 0.36, 2.32, d / 2 + 1.3, 1);
    }
  }
  const swapped = Math.abs(Math.sin(rotation)) > 0.6;
  colliders.push({ x, z, width: swapped ? d : w, depth: swapped ? w : d, type: 'box' });
  return house;
}

function makeTrees(root) {
  const positions = [];
  for (let i = 0; i < 54; i += 1) {
    const a = random() * Math.PI * 2, r = 60 + random() * 29;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if ((Math.abs(x) < 10 && z > 73) || Math.hypot(x + 14, z - 86) < 8) continue;
    positions.push({ x, z, s: 0.8 + random() * 0.5 });
  }
  for (const [x,z] of [[-21,29],[-28,32],[-43,25],[-44,0],[-51,-14],[25,32],[34,25],[37,16],[39,-14],[24,-37],[-19,-39],[-32,-32]]) positions.push({x,z,s:0.9+random()*0.5});
  // Fractal branching trees with alpha-masked leaf cards, four instanced variants.
  return createFractalForest(root, positions, { variants: 4, seed: 77 });
}

function makeFlowers(root) {
  const count = 150;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.095, 0), material('#e3b0a7'), count);
  const dummy = new THREE.Object3D(); const color = new THREE.Color();
  for (let i=0;i<count;i+=1) {
    const center=i%2===0?{x:15,z:6}:{x:-34,z:16};
    const a=random()*Math.PI*2,r=5.2+random()*3.9;
    dummy.position.set(center.x+Math.cos(a)*r,0.21,center.z+Math.sin(a)*r);
    dummy.scale.set(1+random(),0.7+random(),1+random()); dummy.updateMatrix();flowers.setMatrixAt(i,dummy.matrix);
    color.set(['#e4ad94','#f4d99d','#bf9eb4','#dcf0d0'][i%4]);flowers.setColorAt(i,color);
  }
  root.add(flowers);
}

function makeStreetLights(root) {
  const post = material('#33464e', { metalness: 0.5, roughness: 0.6, pattern: 'metal' });
  const glow = material('#ffdea8', { emissive: '#ffc379', emissiveIntensity: 3.1, roughness: 0.3 });
  for(let i=0;i<18;i+=1){
    const a=i/18*Math.PI*2,r=38.5;const x=Math.cos(a)*r,z=Math.sin(a)*r;
    const lamp=groupAt(root,x,z);
    // stepped cast-iron base, fluted column and collar
    detailCylinder(lamp,0.2,0.34,0.3,post,0,0.15,0,12);
    detailCylinder(lamp,0.14,0.2,0.2,post,0,0.4,0,12);
    cylinder(lamp,0.06,0.11,4.1,post,0,2.05,0,10);
    detailCylinder(lamp,0.14,0.15,0.1,post,0,3.88,0,10);
    box(lamp,0.62,0.07,0.07,post,0.25,4.09);
    beam(lamp,v3(0.02,3.55,0),v3(0.5,4.04,0),0.035,post,0.8);
    sphere(lamp,0.19,glow,0.54,3.93,0,1);
    detailCylinder(lamp,0.13,0.18,0.07,post,0.54,3.7,0,8);
    cylinder(lamp,0.32,0.1,0.23,post,0.54,4.19,0,8);
    detailSphere(lamp,0.055,post,0.54,4.33,0,0);
    for(const [dx,dz] of [[0.2,0],[-0.2,0],[0,0.2],[0,-0.2]])detailBox(lamp,0.022,0.36,0.022,post,0.54+dx,3.93,dz);
  }
  for(const [x,z] of [[-14,85],[4,88],[-34,14],[15,12]]){
    const light=new THREE.PointLight('#ffca83',6,13,2);light.position.set(x,3.8,z);root.add(light);
  }
}

function makeDock(root) {
  const wood = material('#8a6448', { pattern: 'wood' }); const trim = material('#b59469', { pattern: 'wood' });
  const darkWood = material('#6c4c35', { pattern: 'wood' }); const iron = material('#33464e', { pattern: 'metal' });
  // deck stringers under the planks
  chamfer(root,0.28,0.3,25.8,darkWood,-1.2,-0.02,94.65);
  chamfer(root,0.28,0.3,25.8,darkWood,2.2,-0.02,94.65);
  for(let i=0;i<23;i+=1){
    box(root,5.2,0.2,0.88,wood,0.5,0.14,82+i*1.15);
    box(root,5.25,0.04,0.045,trim,0.5,0.27,82.4+i*1.15);
    chamfer(root,0.16,0.24,0.92,trim,-2.13,0.13,82+i*1.15);
    chamfer(root,0.16,0.24,0.92,trim,3.13,0.13,82+i*1.15);
  }
  for(const x of [-2,3])for(let i=0;i<6;i+=1){
    cylinder(root,0.17,0.2,2.4,wood,x,-0.45,84+i*4.4,10);
    sphere(root,0.21,trim,x,0.79,84+i*4.4,0);
    toroid(root,0.25,0.026,darkWood,x,0.5,84+i*4.4,Math.PI/2);
    if(i<5)beam(root,v3(x,0.42,84+i*4.4),v3(x,-0.22,88.4+i*4.4),0.055,darkWood);
  }
  // mooring bollards and a boarding ladder at the far end
  for(const x of [-1.4,2.6]){
    chamfer(root,0.46,0.2,0.46,iron,x,0.3,106.9);
    detailCylinder(root,0.16,0.2,0.52,iron,x,0.62,106.9,12);
    detailSphere(root,0.17,iron,x,0.92,106.9,1);
  }
  for(const x of [0.15,0.85])detailCylinder(root,0.04,0.04,1.9,iron,x,0.15,107.82,6);
  for(let i=0;i<4;i+=1)detailBox(root,0.7,0.05,0.05,iron,0.5,-0.55+i*0.4,107.82);
  for(const x of [-1.8,3.2]){
    const pole=groupAt(root,x,96);
    detailCylinder(pole,0.16,0.24,0.24,iron,0,0.12,0,10);
    cylinder(pole,0.055,0.08,3.3,iron,0,1.75,0,8);
    detailCylinder(pole,0.1,0.14,0.05,iron,0,3.18,0,8);
    sphere(pole,0.23,material('#ffdea8',{emissive:'#ffc47e',emissiveIntensity:3.2}),0,3.43,0,1);
    detailSphere(pole,0.05,iron,0,3.69,0,0);
  }
}

function makeBench(root) {
  const bench=groupAt(root,-14,86.9);
  const wood=material('#9d7150',{pattern:'wood'}),iron=material('#354c51',{metalness:0.4,pattern:'metal'});
  for(let i=0;i<4;i+=1){box(bench,3.8,0.11,0.18,wood,0,0.73,-0.32+i*0.22);box(bench,3.8,0.14,0.11,wood,0,1.04+i*0.22,-0.48);}
  chamfer(bench,3.96,0.14,0.24,wood,0,1.8,-0.48);
  chamfer(bench,2.9,0.09,0.1,iron,0,0.2,-0.06);
  for(const x of [-1.48,1.48]){
    box(bench,0.12,0.72,0.79,iron,x,0.35);
    box(bench,0.11,1.25,0.12,iron,x,1.0,-0.5);
    box(bench,0.18,0.08,0.88,wood,x,1.18,0.0);
    detailSphere(bench,0.095,wood,x,1.18,0.42,1);
    chamfer(bench,0.26,0.08,0.96,iron,x,0.04,0);
  }
  const envelope=groupAt(root,-14,84.3);box(envelope,0.45,0.035,0.28,material('#fff0cf'),0,0.05,0);
  cylinder(envelope,0.19,0.22,0.66,material('#d4bc8d',{pattern:'wood'}),0,0.31,0,12);
  return bench;
}

function makeDance(root) {
  const dance=groupAt(root,15,6);
  const stoneMat=material('#b5ab90',{pattern:'stone'}),iron=material('#465b55',{pattern:'metal'});
  // stepped stone drum with a moulded outer kerb
  detailCylinder(dance,5.5,5.95,0.18,stoneMat,0,-0.02,0,48);
  cylinder(dance,5.2,5.5,0.24,material('#927f6d',{pattern:'paving'}),0,0.04,0,48);
  toroid(dance,5.42,0.11,stoneMat,0,0.12,0,Math.PI/2,0,6,64);
  cylinder(dance,4.8,4.85,0.035,material('#8d7158',{pattern:'wood'}),0,0.18,0,48);
  const glowMat=material('#e9bb87',{emissive:'#efb16c',emissiveIntensity:2.3});
  const edge=mesh(new THREE.TorusGeometry(4.93,0.05,8,64),glowMat,dance,0,0.21);edge.rotation.x=Math.PI/2;
  for(let i=0;i<12;i+=1){const a=i/12*Math.PI*2;sphere(dance,0.09,glowMat,Math.cos(a)*4.95,0.25,Math.sin(a)*4.95,0);}
  for(const [x,z]of[[-5,-5],[5,-5],[-5,5],[5,5]]){
    chamfer(dance,0.5,0.36,0.5,stoneMat,x,0.17,z);
    cylinder(dance,0.065,0.1,4.2,iron,x,2.1,z,10);
    chamfer(dance,0.4,0.22,0.4,iron,x,4.06,z);
    sphere(dance,0.13,glowMat,x,4.2,z,0);
    detailSphere(dance,0.075,glowMat,x,4.41,z,0);
  }
  const bulbPositions=[];
  for(let side=0;side<4;side+=1){
    const start=new THREE.Vector3(side<2?-5:5,4.12,side%2===0?-5:5);
    const end=new THREE.Vector3(side===1||side===2?-5:5,4.12,side>=2?5:-5);
    const positions=[];
    for(let i=0;i<=32;i+=1){const t=i/32;const p=start.clone().lerp(end,t);p.y-=Math.sin(t*Math.PI)*0.8;positions.push(p);if(i%2===0)bulbPositions.push(p);}
    const geometry=new THREE.BufferGeometry().setFromPoints(positions);dance.add(new THREE.Line(geometry,new THREE.LineBasicMaterial({color:'#bc9f76'})));
  }
  const bulbs=new THREE.InstancedMesh(new THREE.SphereGeometry(0.065,6,6),glowMat,bulbPositions.length);const dummy=new THREE.Object3D();
  bulbPositions.forEach((p,i)=>{dummy.position.copy(p);dummy.updateMatrix();bulbs.setMatrixAt(i,dummy.matrix);});dance.add(bulbs);
  const light=new THREE.PointLight('#ffd4a3',9,18,2);light.position.set(0,3.5,0);dance.add(light);
  makeSign(root,'Our Dance Spot','SLOW SONGS · ONLY US',15,12.5,Math.PI);
  return {group:dance,glowMat};
}

function makeBoat(root) {
  const boat=new THREE.Group();boat.position.set(5,-0.25,104);root.add(boat);
  const shape=new THREE.Shape();shape.moveTo(0,3.8);shape.bezierCurveTo(1.1,3,1.9,1.4,1.85,-2.6);shape.quadraticCurveTo(0,-3.05,-1.85,-2.6);shape.bezierCurveTo(-1.9,1.4,-1.1,3,0,3.8);
  const hullGeo=new THREE.ExtrudeGeometry(shape,{depth:0.5,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:0.08,bevelThickness:0.08});hullGeo.rotateX(-Math.PI/2);hullGeo.rotateY(Math.PI);
  mesh(hullGeo,material('#e6d8b8',{roughness:0.4,pattern:'plaster'}),boat,0,0.4);
  box(boat,2.5,0.12,4.7,material('#7f6249',{pattern:'wood'}),0,0.77,-0.15);
  box(boat,1.9,0.55,0.36,material('#f5e7ca',{pattern:'plaster'}),0,1.03,-1.3);
  box(boat,1.65,0.14,0.77,material('#967565',{pattern:'plaster'}),0,0.94,-0.96);
  box(boat,1.6,0.43,0.35,material('#f5e7ca',{pattern:'plaster'}),0,1.04,0.19);
  box(boat,1.6,0.14,0.65,material('#967565',{pattern:'plaster'}),0,0.94,0.5);
  const railMat=material('#b4c6c5',{metalness:0.7,roughness:0.25,pattern:'metal'});
  for(const x of [-1.47,1.47])for(const z of [-1.8,0.4,2])cylinder(boat,0.026,0.026,0.65,railMat,x,0.94,z,6);
  for(const x of [-1.47,1.47])box(boat,0.05,0.05,4.1,railMat,x,1.25,0.15);
  // mast, boom, bowsprit, stays, life ring and cleats
  const mastMat=material('#8a6448',{pattern:'wood'}),ropeMat=material('#d4bf9a');
  detailCylinder(boat,0.055,0.09,4.6,mastMat,0,3.0,0.6,10);
  detailSphere(boat,0.09,railMat,0,5.34,0.6,1);
  beam(boat,v3(0,1.85,0.6),v3(0,1.7,-1.45),0.05,mastMat,0.7,8);
  beam(boat,v3(0,5.2,0.6),v3(0,1.0,3.15),0.018,ropeMat,0.9,5);
  beam(boat,v3(0,5.2,0.6),v3(0,1.05,-2.45),0.018,ropeMat,0.9,5);
  beam(boat,v3(0,0.95,2.6),v3(0,1.25,4.05),0.05,mastMat,0.7,6);
  toroid(boat,0.3,0.075,material('#f5ece0',{pattern:'plaster'}),0.98,1.05,-0.8,0,Math.PI/2);
  for(const zCleat of [-2.1,2.4])for(const xCleat of [-1.2,1.2])chamfer(boat,0.22,0.08,0.1,railMat,xCleat,1.22,zCleat);
  const lamp=material('#ffda9e',{emissive:'#ffc98c',emissiveIntensity:3.2});
  sphere(boat,0.18,lamp,0,1.12,2.2,0);
  const wake=mesh(new THREE.PlaneGeometry(2.7,5),new THREE.MeshBasicMaterial({color:'#b4e1df',transparent:true,opacity:0.13,depthWrite:false}),boat,0,-0.21,-4.7);wake.rotation.x=-Math.PI/2;wake.visible=false;wake.userData.excludeInstancing=true;
  return {group:boat,wake};
}

function makeBalloon(root) {
  const balloon=new THREE.Group();balloon.position.set(-34,0,16);root.add(balloon);
  const wood=material('#a67b50',{pattern:'wood'}),trim=material('#dfb784',{pattern:'metal'}),rope=material('#d4bf9a');
  box(balloon,2.35,0.16,2.35,wood,0,0.13);
  for(const x of [-1.07,1.07])for(let i=0;i<5;i+=1)box(balloon,0.1,0.15,2.2,wood,x,0.33+i*0.2,0);
  for(const z of [-1.07,1.07])for(let i=0;i<5;i+=1)box(balloon,2.2,0.15,0.1,wood,0,0.33+i*0.2,z);
  for(const x of [-0.87,0.87])for(const z of [-0.87,0.87]){
    const from=new THREE.Vector3(x,1.2,z),to=new THREE.Vector3(x*2.4,7.7,z*2.4);
    const length=from.distanceTo(to);const r=cylinder(balloon,0.032,0.032,length,rope,(from.x+to.x)/2,(from.y+to.y)/2,(from.z+to.z)/2,5);
    r.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),to.clone().sub(from).normalize());
  }
  // basket rim, corner guards, burner frame and envelope bands
  toroid(balloon,1.13,0.09,trim,0,1.13,0,Math.PI/2,0,6,32);
  for(const x of [-1.06,1.06])for(const z of [-1.06,1.06])chamfer(balloon,0.19,0.26,0.19,trim,x,1.16,z);
  detailCylinder(balloon,0.2,0.3,0.32,trim,0,5.0,0,10);
  for(const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]])beam(balloon,v3(sx*0.98,1.2,sz*0.98),v3(sx*0.3,4.86,sz*0.3),0.026,trim,0.9);
  toroid(balloon,2.72,0.075,material('#ead6b8',{pattern:'plaster'}),0,6.35,0,Math.PI/2,0,6,36);
  for(const [sx,sz] of [[1,0],[-1,0],[0,1],[0,-1]])beam(balloon,v3(sx*1.0,1.16,sz*1.0),v3(sx*2.68,6.42,sz*2.68),0.024,rope,0.9);
  toroid(balloon,0.5,0.08,trim,0,15.38,0,Math.PI/2,0,6,16);
  const palette=['#e6a98b','#ecd4a3','#ead6b8','#b87570','#e6a98b','#ecd4a3','#ead6b8','#b87570'];
  // One shared wedge geometry, rotated and tinted per instance: 8 panels, 1 draw call.
  const panels=new THREE.InstancedMesh(new THREE.SphereGeometry(4.2,12,12,0,Math.PI/4),material('#ffffff',{side:THREE.DoubleSide}),8);
  const panelTransform=new THREE.Object3D();const panelColor=new THREE.Color();
  panels.name='instances:balloon-gore';panels.castShadow=true;panels.receiveShadow=true;
  for(let i=0;i<8;i+=1){
    panelTransform.position.set(0,10.3,0);panelTransform.rotation.set(0,i*Math.PI/4,0);panelTransform.scale.set(1,1.22,1);panelTransform.updateMatrix();
    panels.setMatrixAt(i,panelTransform.matrix);panels.setColorAt(i,panelColor.set(palette[i]));
  }
  panels.instanceMatrix.needsUpdate=true;if(panels.instanceColor)panels.instanceColor.needsUpdate=true;balloon.add(panels);
  const ring=mesh(new THREE.TorusGeometry(0.66,0.13,8,16),trim,balloon,0,5.3);ring.rotation.x=Math.PI/2;
  // Burner flame is pushed above 1.0 in linear light so it blooms as a hot glow.
  const flameMat=new THREE.MeshBasicMaterial({color:'#ffca8a'});flameMat.color.multiplyScalar(2.6);
  const flame=mesh(new THREE.ConeGeometry(0.13,0.65,8),flameMat,balloon,0,5.7);flame.userData.excludeInstancing=true;
  return {group:balloon,flame};
}

function makeDistantIslands(root) {
  const rock=material('#374f56',{pattern:'stone'}),rockLight=material('#4a6468',{pattern:'stone'});
  for(const [x,z,s]of[[-235,-135,48],[240,-220,35],[-260,140,22],[310,160,48]]){
    cylinder(root,0.4,s,12,rock,x,-7,z,9);
    sphere(root,s*0.5,material('#354e51',{pattern:'stone'}),x-s*0.17,-2.5,z,1);
    // secondary peaks and cliff slabs give the horizon islands a real silhouette
    detailCylinder(root,0.3,s*0.34,16,rockLight,x+s*0.28,2,z+s*0.18,10);
    detailCylinder(root,0.2,s*0.22,10,rock,x-s*0.42,-1,z-s*0.22,9);
    detailSphere(root,s*0.24,rockLight,x+s*0.1,8,z-s*0.3,1);
  }
}

export function createIsland(scene) {
  resetDetailStats();
  const root=new THREE.Group();scene.add(root);const colliders=[];
  cylinder(root,107,117,3.3,material('#8b9171',{pattern:'grass'}),0,-2.05,0,96);
  const beach=cylinder(root,106.5,107,0.6,material('#d7bb8c',{pattern:'sand'}),0,-0.41,0,96);beach.receiveShadow=true;
  cylinder(root,101.5,104,0.25,material('#73836c',{pattern:'grass'}),0,-0.09,0,96);
  const square=cylinder(root,23,23.5,0.12,material('#bba892',{pattern:'paving'}),0,0.045,2,64);square.receiveShadow=true;
  const road=mesh(new THREE.RingGeometry(36.5,44,80),material('#a69c84',{pattern:'cobble'}),root,0,0.073,0);road.rotation.x=-Math.PI/2;
  const innerRoad=mesh(new THREE.PlaneGeometry(4.7,90),material('#a69c84',{pattern:'cobble'}),root,0,0.08,42);innerRoad.rotation.x=-Math.PI/2;
  const townRoad=mesh(new THREE.PlaneGeometry(90,3.7),material('#a69c84',{pattern:'cobble'}),root,0,0.083,-7);townRoad.rotation.x=-Math.PI/2;
  // stone kerb around the plaza and along the inner road, with roadside bollards
  const kerbStone=material('#b5ab90',{pattern:'stone'});
  cylinder(root,23.55,23.8,0.22,kerbStone,0,0.075,2,96);
  chamfer(root,0.36,0.2,60,kerbStone,-2.53,0.08,55);
  chamfer(root,0.36,0.2,60,kerbStone,2.53,0.08,55);
  for(let i=0;i<6;i+=1){
    const bz=30+i*11;
    for(const bx of [-2.98,2.98]){
      chamfer(root,0.42,0.18,0.42,kerbStone,bx,0.09,bz);
      chamfer(root,0.3,0.62,0.3,kerbStone,bx,0.48,bz);
      detailSphere(root,0.17,kerbStone,bx,0.84,bz,1);
    }
  }
  const {clockFaces}=makeTower(root);colliders.push({type:'circle',x:0,z:-7,radius:4.2});
  const houses=[
    {x:-18,z:-25,width:8,depth:7,height:7,color:'#c9927f',shop:true},
    {x:19,z:-27,width:9,depth:7,height:6.4,color:'#c1b08c',shop:true},
    {x:-27,z:-7,width:8,depth:7,height:5.8,color:'#aaaf9d',shop:true,rotation:Math.PI/2},
    {x:27,z:-6,width:8,depth:7,height:6.5,color:'#c2938e',rotation:-Math.PI/2},
    {x:-23,z:28,width:9,depth:7,height:6,color:'#b5a68d',rotation:Math.PI},
    {x:22,z:31,width:9,depth:8,height:6.5,color:'#a2b0ab',rotation:Math.PI},
    {x:-52,z:-32,width:9,depth:7,height:5.4,color:'#b9a58a'},
    {x:48,z:-32,width:8,depth:7,height:5.8,color:'#c4a388'},
    {x:55,z:7,width:8,depth:6,height:5.2,color:'#adaca0',rotation:-Math.PI/2},
    {x:-55,z:14,width:9,depth:7,height:5.7,color:'#bbaa93',rotation:Math.PI/2},
  ];
  houses.forEach((h)=>makeHouse(root,colliders,h));
  const trees = makeTrees(root);
  makeFlowers(root);makeStreetLights(root);makeDock(root);makeDistantIslands(root);
  const bench=makeBench(root);colliders.push({type:'box',x:-14,z:86.9,width:4.2,depth:0.35});
  const dance=makeDance(root);const boat=makeBoat(root);const balloon=makeBalloon(root);
  cylinder(root,4.75,5.1,0.25,material('#b5ab90',{pattern:'stone'}),-34,0.095,16,40);
  for(let i=0;i<8;i+=1){const a=i/8*Math.PI*2;const x=-34+Math.cos(a)*5.6,z=16+Math.sin(a)*5.6;cylinder(root,0.045,0.045,1.0,material('#967c57',{pattern:'wood'}),x,0.5,z,6);}
  makeSign(root,'Up, Up & Away','A DIFFERENT KIND OF VIEW',-34,9,0);
  makeSign(root,'A Letter For You','JUST A FEW WORDS FROM THE HEART',-19,83,0.35);
  // Static world meshes batch at the root. The boat and balloon batches stay
  // parented to their movable groups so their flight transforms carry them.
  const batchResults=[
    instanceStatic(root,{excludeSubtrees:[boat.group,balloon.group]}),
    instanceStatic(boat.group),
    instanceStatic(balloon.group),
  ];
  const instancing=batchResults.reduce((totals,result)=>{
    totals.batches+=result.batches;totals.instances+=result.instances;totals.collapsedMeshes+=result.collapsedMeshes;totals.skippedSingleMeshes+=result.skippedSingleMeshes;return totals;
  },{batches:0,instances:0,collapsedMeshes:0,skippedSingleMeshes:0,anchors:batchResults.length});
  instancing.renderables=renderableStats(root);
  instancing.materials={
    textured:[...new Set([...materials.values()].map((mat)=>mat.userData.proceduralPattern).filter(Boolean))],
    patternSets:cachedProceduralPatterns(),
  };
  instancing.trees=trees.totals;
  instancing.details={...detailStats};
  return {
    root,colliders,boat,balloon,bench,clockFaces,dance,instancing,trees,
    dockPosition:new THREE.Vector3(2,0.27,100),
    dancePosition:new THREE.Vector3(15,0.23,6),
    benchPosition:new THREE.Vector3(-14,0.75,86.65),
  };
}
